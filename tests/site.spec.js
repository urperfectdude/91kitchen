import { test as base, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fillDish } from './fill-dish.js';
import { layoutFaults } from './layout.js';

// Every test fails on an uncaught error, a console error (including CSP) or a broken same-site request.
const test = base.extend({
  page: async ({ page }, use) => {
    const problems = [];
    page.on('pageerror', e => problems.push(String(e)));
    page.on('console', m => m.type() === 'error' && problems.push(m.text()));
    page.on('response', r => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
    await use(page);
    expect(problems).toEqual([]);
  },
});
const at = (page, time) => page.clock.setFixedTime(new Date(time));
const MORNING = '2026-12-20T10:00:00+05:30'; // Sunday, so tomorrow is Monday (Idli Chutney)
const LATE = '2026-12-20T21:30:00+05:30';

test('landing cart carries over to checkout, payment and cancellation', async ({ page }) => {
  await at(page, MORNING);
  await page.goto('./');
  await page.getByRole('button', { name: 'Add for tomorrow Idli Chutney' }).click();
  await page.getByRole('button', { name: 'Add for tomorrow Aappe Chutney' }).click();
  await expect(page.locator('#carttext')).toHaveText('2 breakfasts added for tomorrow');
  await page.getByRole('link', { name: 'Checkout' }).click();

  await expect(page.getByRole('heading', { name: 'Your cart' })).toBeVisible();
  await expect(page.locator('.line')).toHaveCount(2);
  await expect(page.locator('.line').nth(1)).toContainText('Tomorrow · Breakfast');
  await page.reload();
  await expect(page.locator('.line')).toHaveCount(2); // saved, and not added twice

  await expect(page.locator('.row', { hasText: 'Introductory discount' })).toContainText('−₹20');
  await page.getByRole('button', { name: 'Pay ₹98', exact: true }).click(); // 49 + 49, no tax added
  await page.getByRole('button', { name: 'Track my orders' }).click();
  const aappe = page.locator('.oc', { hasText: 'Aappe Chutney' }).filter({ hasText: 'Awaiting chef' });
  await aappe.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Yes, cancel' }).click();
  await page.getByRole('button', { name: /^History/ }).click();
  await expect(page.locator('.oc', { hasText: 'Aappe Chutney' }).filter({ hasText: '1 meal credit added' })).toBeVisible();
  // The credit takes one of the next two meals off the total.
  await page.goto('app/?cart=idli,aappe');
  await expect(page.locator('.row', { hasText: '1 meal credit' })).toContainText('−₹49');
  await page.getByRole('button', { name: 'Pay ₹49', exact: true }).click();
  await page.getByRole('button', { name: 'Track my orders' }).click();
  await expect(page.locator('.oc', { hasText: 'paid with 1 meal credit' })).toHaveCount(1);
});

test('the landing page names no places, offers or refunds in its menu and plan text', async ({ page }) => {
  await page.goto('./');
  const lead = page.locator('.lead', { hasText: 'Breakfasts you’d make at home' });
  await expect(lead).toHaveText('Breakfasts you’d make at home if you had the time, delivered to your door. Order by 8 PM the night before; it arrives 8:30–9:30 AM.');
  await expect(page.locator('.plan').nth(1)).not.toContainText(/From |[Rr]efund/);
  await expect(page.locator('main')).not.toContainText(/refund/i);
});

test('after 8 PM the landing page books the next open day', async ({ page }) => {
  await at(page, LATE);
  await page.goto('./');
  await page.getByRole('button', { name: 'Add for Tuesday Kaande Pohe' }).click();
  await page.getByRole('link', { name: 'Checkout' }).click();
  await expect(page.locator('.line')).toContainText('Kaande Pohe');
  await expect(page.locator('.line')).toContainText('22 Dec');
});

test('dishes in one slot share the plates the kitchen cooks', async ({ page }) => {
  await at(page, MORNING);
  await page.goto('app/');
  const left = parseInt(await page.locator('.left').textContent());
  await page.getByRole('button', { name: 'Add Aappe Chutney', exact: true }).click();
  const more = page.getByRole('button', { name: 'Add one Aappe Chutney' });
  await expect(more).toBeFocused(); // focus survives the re-render
  for (let i = 1; i < left; i++) await more.click();
  await page.getByRole('button', { name: 'Add Idli Chutney', exact: true }).click();
  await expect(page.locator('#toast')).toHaveText('That’s all the plates left.');
  await expect(page.locator('.cartbar')).toContainText(`${left} meals`);
});

test('plan links open the chosen plan, and the customer picks each day’s dish', async ({ page }) => {
  await at(page, MORNING);
  await page.goto('./');
  await page.getByRole('link', { name: 'Choose this plan' }).nth(1).click();
  await expect(page.locator('.plan[aria-pressed=true]')).toContainText('30 breakfasts');
  await page.locator('.plan', { hasText: '7 breakfasts' }).click();
  await expect(page.getByText('Your first week, added up')).toBeVisible();
  const pick = page.locator('.pick select').first(), other = await pick.locator('option').nth(1).getAttribute('value');
  await pick.selectOption(other);
  await expect(page.locator('.pick select').first()).toHaveValue(other);
  await page.getByRole('button', { name: /& start$/ }).click(); // the preview pays straight away
  await expect(page.getByText(/7 breakfasts started from/)).toBeVisible();
});

test('chef can sign in and accept a landing-page order', async ({ page }) => {
  await at(page, MORNING);
  await page.goto('app/?cart=idli&date=2026-12-21'); // on Monday's menu
  await page.getByRole('button', { name: /^Pay ₹/ }).click();
  await page.getByRole('button', { name: 'Track my orders' }).click();
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('button', { name: 'Chef console' }).click();
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code sent by SMS').fill('123456');
  await page.getByRole('button', { name: 'Verify & continue' }).click();
  const order = page.locator('.kord', { hasText: 'Idli Chutney' }).filter({ hasText: 'Aarav' });
  await order.getByRole('button', { name: 'Accept' }).click();
  await expect(order).toContainText('Accepted');
});

test('chef adds an order for a customer who called', async ({ page }) => {
  await at(page, MORNING); await page.setViewportSize({ width: 320, height: 700 });
  await page.goto('app/?tab=account');
  await page.getByRole('button', { name: 'Chef console' }).click();
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code sent by SMS').fill('123456');
  await page.getByRole('button', { name: 'Verify & continue' }).click();
  await page.getByRole('button', { name: 'Add an order for a customer' }).click();
  await page.getByRole('button', { name: 'Add order', exact: true }).click();
  await expect(page.locator('#toast')).toContainText('10-digit mobile number');
  await page.getByLabel('Customer’s mobile number').fill('90000 00099');
  await page.getByLabel('Customer’s name').fill('Sunita Rao');
  const date = page.getByLabel('Date'), dish = page.locator('#kodish');
  await date.selectOption({ index: 2 });
  const want = await page.evaluate(async d => { const { WEEK } = await import('../js/dishes.js'); return WEEK[new Date(d + 'T00:00').getDay()]; }, await date.inputValue());
  expect(await dish.locator('option').evaluateAll(l => l.map(o => o.value))).toEqual(want); // that day's menu
  await dish.selectOption(want[1]);
  await page.getByLabel('Quantity').fill('3');
  await expect(page.locator('#kototal')).toHaveText('₹147');
  expect(await layoutFaults(page)).toEqual([]);
  const { violations } = await new AxeBuilder({ page }).include('#sheet').analyze(); expect(violations.map(v => v.id)).toEqual([]);
  await page.getByRole('button', { name: 'Add order', exact: true }).click();
  const row = page.locator('.kord', { hasText: 'Sunita Rao' });
  await expect(row).toContainText('3 plates'); await expect(row).toContainText('₹147 to collect'); await expect(row).toContainText('Accepted');
  expect(await layoutFaults(page)).toEqual([]);
  await row.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByText('tell the customer yourself')).toBeVisible();
  await page.getByRole('button', { name: 'Ran short of ingredients' }).click();
  await expect(row).toContainText('Declined');
});

test('landing page: one nutrition chart, breakfast only, no features we don’t have', async ({ page }) => {
  await page.goto('./');
  await expect(page.locator('.ncard .chip')).toHaveCount(0);
  await expect(page.locator('.ncard')).toContainText('300 kcal');
  await expect(page.locator('.ncard .nrow')).toHaveCount(4);
  await expect(page.locator('.ncard')).not.toContainText('Sample');
  await expect(page.locator('footer')).toContainText('91kitchen is a product of Step Ek Technologies LLP');
  await expect(page.locator('body')).not.toContainText(/lunch|dinner|autopay|reminder|\{\{/i);
  await page.goto('app/');
  await expect(page.locator('body')).not.toContainText(/lunch|dinner|autopay/i);
  await expect(page.getByRole('banner')).toHaveCount(0); // no header bar in the app
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('link', { name: 'About 91kitchen' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toContainText('Healthy, homely breakfast');
});

test('chef adds a dish and customers can order it', async ({ page }) => {
  await at(page, MORNING);
  await page.goto('app/?tab=account');
  await page.getByRole('button', { name: 'Chef console' }).click();
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code sent by SMS').fill('123456');
  await page.getByRole('button', { name: 'Verify & continue' }).click();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'Add a dish' }).click();
  await fillDish(page);
  await page.locator('#kd-add').selectOption({ label: 'Thalipeeth' }); // a fourth dish on tomorrow's menu
  await expect(page.locator('#kd-3')).toBeVisible();
  // Picking a dish that's already on that day swaps the two.
  const [one, , three] = await page.locator('.pickrow [id^="kd-"]').evaluateAll(l => l.map(x => x.value));
  await page.locator('#kd-0').selectOption(three);
  await expect(page.locator('#kd-0')).toHaveValue(three);
  await expect(page.locator('#kd-2')).toHaveValue(one);
  const row = page.locator('.picks').filter({ has: page.locator('#kd-0') });
  await row.getByRole('button', { name: /^Remove / }).nth(1).click();
  await expect(row.locator('.pickrow')).toHaveCount(3);
  await expect(page.locator('#toast')).toContainText('Customers see it now');
  await page.getByRole('navigation', { name: 'Chef' }).getByRole('button', { name: /^Orders/ }).click();
  await page.getByRole('button', { name: 'Back to the app' }).click();
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.getByRole('button', { name: 'Add Thalipeeth' }).click();
  await expect(page.locator('.cartbar')).toContainText('₹95');
});

test('the starting menu has three dishes every day', async ({ page }) => {
  await at(page, MORNING);
  await page.goto('app/');
  const days = page.getByRole('group', { name: 'Day', exact: true }).getByRole('button');
  await expect(days).toHaveCount(7);
  for (let i = 0; i < 7; i++) { await days.nth(i).click(); await expect(days.nth(i)).toHaveAttribute('aria-pressed', 'true'); await expect(page.locator('article.dish')).toHaveCount(3); }
});

test('WhatsApp button: opens our number, and never sits on the cart bar or the footer', async ({ page }) => {
  await at(page, MORNING);
  for (const [width, height] of [[320, 640], [390, 800], [768, 900], [1280, 800]]) {
    await page.setViewportSize({ width, height }); await page.goto('./');
    const wa = page.getByRole('link', { name: 'Chat with us on WhatsApp' });
    await expect(wa).toHaveAttribute('href', /^https:\/\/wa\.me\/918291931689\?text=/);
    const box = await wa.boundingBox();
    expect(box.height).toBeGreaterThanOrEqual(48); expect(box.width).toBeGreaterThanOrEqual(48);
    expect(box.x + box.width).toBeLessThanOrEqual(width - 12); expect(box.y + box.height).toBeLessThanOrEqual(height - 12); // on screen from the start
    await expect(wa.getByText('Chat with us')).toBeVisible({ visible: width > 1000 });
    const clear = async other => { const a = await wa.boundingBox(), b = await other.boundingBox(); expect(a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y, `${width}px`).toBe(true); };
    await page.locator('[data-add]:not(:disabled)').first().click();
    await expect(page.locator('#cartbar')).toBeVisible();
    await clear(page.locator('#cartbar > div'));
    await page.evaluate(() => scrollTo({ top: 1e6, behavior: 'instant' }));
    await clear(page.locator('#cartbar > div')); await clear(page.locator('footer'));
    await page.evaluate(() => { try { localStorage.clear(); } catch { /* storage is off */ } });
  }
});

test('every dish of the day gets the same card', async ({ page }) => {
  await at(page, MORNING);
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('app/');
  const cards = page.locator('article.dish');
  await expect(cards).toHaveCount(3); // Monday: idli, aappe, upma
  for (const width of [320, 360]) { // on the narrowest phones a long name takes two lines
    await page.setViewportSize({ width, height: 800 });
    const sizes = await cards.evaluateAll(l => l.map(e => `${e.offsetWidth}x${e.offsetHeight}`));
    expect(new Set(sizes).size).toBe(1);
  }
  await expect(cards.getByRole('button', { name: /^Add / })).toHaveCount(3);
  const before = await cards.first().evaluate(e => e.offsetHeight);
  await page.getByRole('button', { name: 'Add Idli Chutney', exact: true }).click();
  await expect(cards.first().locator('.step')).toBeVisible();
  expect(await cards.first().evaluate(e => e.offsetHeight)).toBe(before); // adding doesn't make the card jump
  await cards.nth(2).getByRole('button', { name: /^See what’s in/ }).click();
  await expect(page.getByRole('dialog')).toContainText('Nutrition per portion');
});

test('after cutoff the day says so once and nothing can be added', async ({ page }) => {
  await at(page, LATE);
  await page.goto('app/');
  await page.locator('.dates button').first().click();
  await expect(page.locator('.menu .closed')).toHaveCount(1);
  await expect(page.locator('article.dish')).toHaveCount(3);
  await expect(page.getByRole('button', { name: /^Add / })).toHaveCount(0);
});

test('with the app on the device, the pages offer to open it instead of installing', async ({ page }) => {
  await page.addInitScript(() => { navigator.getInstalledRelatedApps = async () => [{ platform: 'webapp' }]; });
  await page.goto('./');
  await expect(page.getByRole('link', { name: 'Open app' })).toHaveCount(2);
  await expect(page.locator('[data-install]')).toHaveCount(0);
  await page.goto('app/?tab=account');
  await expect(page.getByRole('link', { name: 'Open app' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add to home screen' })).toHaveCount(0);
});

test('inside the installed app there is no install offer, and the landing page leads to ordering', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { value: true }));
  await page.goto('app/?tab=account');
  await expect(page.getByRole('link', { name: 'About 91kitchen' })).toBeVisible();
  await expect(page.getByText(/home screen|Open app/)).toHaveCount(0);
  await page.goto('./');
  await expect(page).toHaveURL(/\/app\/$/);
});

test('install button explains the steps when the browser has no prompt', async ({ page }) => {
  await page.goto('./');
  await page.locator('[data-install]').first().click();
  await expect(page.getByRole('dialog')).toContainText('Add to Home Screen');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});

test('works offline, but will not take a payment', async ({ page, context }) => {
  await at(page, MORNING);
  await page.goto('./');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await context.setOffline(true);
  await page.goto('app/?cart=idli&date=2026-12-21');
  await expect(page.locator('#offline')).toBeVisible();
  await expect.poll(() => page.locator('.mini img').first().evaluate(i => i.naturalWidth)).toBeGreaterThan(0);
  await page.getByRole('button', { name: /^Pay ₹/ }).click();
  await expect(page.locator('#toast')).toContainText('offline');
  await context.setOffline(false);
});

test('service worker is stamped, skips the API, and icons exist', async ({ page, request }) => {
  const sw = await (await request.get('sw.js')).text();
  expect(sw).toContain("SCOPE + 'api/'");
  expect(sw).not.toMatch(/__[A-Z]+__/);
  const m = await (await request.get('manifest.webmanifest')).json();
  for (const i of m.icons) expect((await request.get(i.src)).status(), i.src).toBe(200);
});

test('internal links and anchors resolve', async ({ page, request }) => {
  await page.goto('./');
  const hrefs = await page.locator('a[href]').evaluateAll(as => [...new Set(as.map(a => a.href))].filter(h => h.startsWith(location.origin)));
  for (const href of hrefs) {
    const res = await request.get(href);
    expect(res.status(), href).toBe(200);
    const id = new URL(href).hash.slice(1);
    if (id) expect(await res.text(), href).toContain(`id="${id}"`);
  }
});

const SCREENS = ['./', 'policies/', 'terms/', 'refunds/', 'contact/', 'app/', 'app/?cart=pohe,upma', 'app/?plan=weekly', 'app/?tab=orders', 'app/?tab=account'];
for (const url of SCREENS) {
  test(`no accessibility violations: ${url}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: page.viewportSize().width, height: 4000 }); // so sticky bars cover nothing
    await page.goto(url);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' | ')}`)).toEqual([]);
  });
}

test('nothing overflows sideways at any width', async ({ page }) => {
  for (const url of SCREENS) {
    await page.goto(url);
    for (const width of [320, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 800 });
      const over = await page.evaluate(() => [...document.querySelectorAll('body *')]
        .filter(e => !e.closest('.scroll,.scene,.vh,svg') && e.getBoundingClientRect().right > innerWidth + 1)
        .map(e => e.className || e.tagName).slice(0, 5));
      expect(over, `${url} at ${width}px`).toEqual([]);
    }
  }
});

test('no text overlaps, gets squeezed or is cut off on small phones', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const check = async where => {
    for (const width of [320, 360, 412]) {
      await page.setViewportSize({ width, height: 800 });
      expect(await layoutFaults(page), `${where} at ${width}px`).toEqual([]);
    }
  };
  for (const url of SCREENS) { await page.goto(url); await check(url); }
  await page.goto('app/?tab=orders');
  await page.getByRole('button', { name: 'Cancel', exact: true }).first().click();
  await check('cancel sheet');
  await page.goto('app/?tab=account');
  await page.getByRole('button', { name: 'Add to home screen' }).click();
  await expect(page.getByRole('heading', { name: 'Add 91kitchen to your home screen' })).toBeVisible();
  await check('install sheet');
});

test('dish photos keep their 4:3 crop and the header stays on one line', async ({ page }) => {
  for (const url of ['./', 'app/']) {
    await page.goto(url);
    if (url === 'app/') await page.getByRole('button', { name: /^See what’s in/ }).first().click();
    const box = await page.locator('.photo img, .pic img').first().boundingBox();
    expect(box.width / box.height, url).toBeCloseTo(4 / 3, 1);
  }
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('./');
    expect((await page.locator('.top').boundingBox()).height).toBeLessThan(90);
  }
});

test('mobile menu opens, navigates and closes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 });
  await page.goto('./');
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  await page.locator('#navlinks').getByRole('link', { name: 'Plans' }).click();
  await expect(page.locator('#navlinks')).toBeHidden();
  await expect(page).toHaveURL(/#plans$/);
});

test('every dish and plan shows its price in rupees, and the policies are linked', async ({ page }) => {
  await page.goto('./');
  const dishes = await page.locator('article.dish').count();
  expect(dishes).toBeGreaterThan(0);
  await expect(page.locator('article.dish .price')).toHaveText(Array(dishes).fill(/^₹\d+$/));
  await expect(page.locator('article.plan .price')).toHaveText([/₹\d+/, /₹\d+/, /₹[\d,]+/]);
  const footer = page.getByRole('navigation', { name: 'Footer' });
  for (const name of ['Contact Us', 'Terms & Conditions', 'Refunds & Cancellations', 'Privacy Policy']) {
    await page.goto('./'); await footer.getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
  }
  await page.goto('contact/');
  await expect(page.getByRole('link', { name: 'support@stepek.in' })).toHaveAttribute('href', 'mailto:support@stepek.in');
});
