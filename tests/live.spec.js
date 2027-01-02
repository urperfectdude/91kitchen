import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { fillDish } from './fill-dish.js';
import { layoutFaults } from './layout.js';

const signIn = async (page, phone) => {
  await page.getByLabel('Mobile number').fill(phone);
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Verify & continue' }).click();
};

test('landing page to kitchen and back, against the real server', async ({ page, browser }) => {
  const problems = [];
  page.on('pageerror', e => problems.push(String(e)));
  page.on('console', m => m.type() === 'error' && problems.push(m.text()));

  await page.goto('/');
  const add = page.locator('[data-add]:not(:disabled)').first(), dish = (await add.locator('.vh').textContent()).trim(); // whatever is on tomorrow's menu
  await add.click();
  await page.getByRole('link', { name: 'Checkout' }).click();
  await expect(page.getByText('Aarav')).toHaveCount(0); // no sample people or orders in the real app
  await page.getByLabel('Delivery location').selectOption('Balaji Symphony');
  await page.getByLabel('Flat and wing, or desk').fill('Flat 7, C wing');
  await page.getByLabel('Flat and wing, or desk').blur();
  const payButton = page.getByRole('button', { name: /^Pay ₹/ });
  await payButton.click();
  await signIn(page, '9000000001'); // paying continues straight after signing in
  await expect(page.getByRole('heading', { name: /^Paid ₹/ })).toBeVisible();
  await page.getByRole('button', { name: 'Track my orders' }).click();
  const order = page.locator('.oc', { hasText: dish });
  await expect(order).toContainText('Awaiting chef');
  await page.reload();
  await expect(order).toContainText('Awaiting chef'); // still signed in, order on the server
  await page.goto('/');
  await expect(page).toHaveURL(/\/app\/$/); // signed in: straight to ordering
  await page.goto('/?about');
  await expect(page.locator('h1')).toContainText('homely');
  await page.goto('/app/?tab=orders');

  const staff = await (await browser.newContext({ timezoneId: 'Asia/Kolkata' })).newPage();
  await staff.goto('http://91kitchen.localhost:4192/app/?tab=account');
  await staff.getByRole('button', { name: 'Sign in with your mobile' }).click();
  await signIn(staff, '9876500004');
  await staff.getByRole('link', { name: 'Chef console' }).click();
  await expect(staff).toHaveURL('http://chef.91kitchen.localhost:4192/'); // its own address, still signed in
  // After 8 PM the order is for the day after tomorrow.
  const row = staff.locator('.kord', { hasText: dish }).filter({ hasText: 'Flat 7, C wing' }), later = staff.locator('.dates button', { hasText: '•' }).first();
  if (!await row.count()) await later.click();
  await expect(row).toContainText('Flat 7, C wing, Balaji Symphony');
  await row.getByRole('button', { name: 'Accept' }).click();
  await expect(row).toContainText('Accepted');
  // An order the chef types in, for someone who called.
  await staff.getByRole('button', { name: 'Add an order for a customer' }).click();
  await staff.getByLabel('Customer’s mobile number').fill('9000000098');
  await staff.getByLabel('Customer’s name').fill('Phone Customer');
  await staff.getByRole('button', { name: 'Add order', exact: true }).click();
  await expect(staff.locator('.kord', { hasText: 'Phone Customer' })).toContainText('to collect');

  await page.reload();
  await expect(order).toContainText('Accepted');
  await order.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Yes, cancel' }).click();
  await page.getByRole('button', { name: /^History/ }).click();
  await expect(order).toContainText('1 meal credit added to your account');
  await expect(page.locator('.box', { hasText: 'One credit is one breakfast' })).toBeVisible();
  // The credit pays for the next one, without a payment screen.
  await page.getByRole('button', { name: 'Menu', exact: true }).click();
  while (!await page.getByRole('button', { name: /^Add / }).count()) await page.locator('.dates button[aria-pressed=true] + button').click();
  await page.getByRole('button', { name: /^Add / }).first().click();
  await page.locator('.cartbar').click();
  await page.getByRole('button', { name: 'Book with 1 meal credit' }).click();
  await expect(page.getByRole('heading', { name: 'Booked with 1 meal credit' })).toBeVisible();
  await page.getByRole('button', { name: 'Track my orders' }).click();
  await expect(page.locator('.oc').first()).toContainText('paid with 1 meal credit');
  await expect(page.locator('.box', { hasText: 'One credit is one breakfast' })).toHaveCount(0); // used
  await page.getByRole('button', { name: 'Account' }).click();
  await expect(page.getByRole('link', { name: 'Chef console' })).toHaveCount(0); // customers never see staff screens
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Orders' }).click();
  await expect(page.locator('.oc')).toHaveCount(0);
  expect(await page.evaluate(() => Object.keys(localStorage).filter(k => k.endsWith(':in')))).toEqual([]); // signed out: the landing page shows again
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('Flat 7'); // nothing personal left behind
  expect(problems).toEqual([]);
});

test('weekly plan and accessibility of the live screens', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 3000 });
  await page.goto('/app/?tab=account');
  await page.getByRole('button', { name: 'Sign in with your mobile' }).click();
  await signIn(page, '9000000002');
  await page.getByLabel('Name').fill('Asha Rao');
  await page.getByLabel('Name').blur();
  await expect(page.locator('.chefc')).toContainText('Asha Rao');
  const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map(v => v.id)).toEqual([]);
  await page.getByLabel('Flat and wing, or desk').fill('Flat 9, D wing');
  await page.getByLabel('Flat and wing, or desk').blur();
  await page.getByLabel('Delivery location').selectOption('Balaji Symphony');
  await expect(page.getByText('We deliver here')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.goto('/app/?plan=weekly'); // an old link still opens the shortest plan
  await expect(page.locator('.plan[aria-pressed=true]')).toContainText('7 breakfasts');
  const pick = page.locator('.pick select').first(), other = await pick.locator('option').nth(1).getAttribute('value');
  await pick.selectOption(other);
  await page.getByRole('button', { name: 'Pay ₹329 & start' }).click();
  await expect(page.getByRole('heading', { name: 'Paid ₹329' })).toBeVisible();
  await page.getByRole('button', { name: 'Track my orders' }).click();
  await expect(page.getByRole('button', { name: 'Upcoming (7)' })).toBeVisible();
  // A plan breakfast can change dish until the cutoff.
  const card = page.locator('.oc', { hasText: 'plan' }).filter({ has: page.getByRole('button', { name: 'Change dish' }) }).first();
  const was = await card.locator('b').first().textContent();
  await card.getByRole('button', { name: 'Change dish' }).click();
  await page.getByRole('dialog').locator('.opt[aria-pressed=false]').first().click();
  await expect(page.getByText('Dish changed. The chef will see it.')).toBeVisible();
  await expect(page.locator('.oc').filter({ hasText: 'plan' }).locator('b').first()).not.toHaveText(was ?? '');
});

test('a location picked while the flat is still being saved is saved too', async ({ page }) => {
  await page.goto('/app/?tab=account');
  await page.getByRole('button', { name: 'Sign in with your mobile' }).click();
  await signIn(page, '9000000097');
  await expect(page.locator('.chefc')).toContainText('9000000097');
  await page.route('**/api/profile', async r => { await new Promise(f => setTimeout(f, 600)); await r.continue(); }); // a slow connection
  await page.getByLabel('Flat and wing, or desk').fill('Flat 3, B wing');
  await page.getByLabel('Flat and wing, or desk').blur();
  const both = page.waitForResponse(r => r.url().endsWith('/api/profile') && r.request().postDataJSON().area);
  await page.getByLabel('Delivery location').selectOption('Balaji Symphony');
  await both;
  await page.reload();
  await expect(page.getByText('We deliver here')).toBeVisible();
  await expect(page.getByLabel('Flat and wing, or desk')).toHaveValue('Flat 3, B wing');
});

test('a chef signs in with the ID and password the admin made', async ({ browser }) => {
  const admin = await browser.newPage();
  await admin.goto('http://admin.91kitchen.localhost:4192/');
  await signIn(admin, '9876500002');
  await admin.locator('section', { hasText: 'Chefs' }).getByRole('button', { name: /^Edit / }).first().click();
  await admin.getByLabel('Chef ID').fill('test-chef');
  await admin.getByRole('button', { name: 'Make a strong password' }).click();
  const pw = await admin.getByLabel('Password').inputValue();
  expect(pw).toMatch(/^[a-zA-Z2-9]{12}$/);
  await admin.getByRole('button', { name: 'Save' }).click();
  await expect(admin.getByRole('dialog')).toContainText(pw);
  await admin.getByRole('button', { name: 'Done' }).click();
  await expect(admin.locator('section', { hasText: 'Chefs' })).toContainText('ID test-chef, password set');
  await admin.close();

  const chef = await browser.newPage();
  await chef.goto('http://chef.91kitchen.localhost:4192/');
  await chef.getByRole('button', { name: 'Use your chef ID and password' }).click();
  await chef.getByLabel('Chef ID').fill('test-chef');
  await chef.getByLabel('Password').fill(pw);
  await chef.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(chef.getByText('You’re signed in.')).toBeVisible();
  await expect(chef.getByRole('button', { name: 'Use your chef ID and password' })).toBeHidden();
  await chef.close();
});

test('location finds the society, and says so when you are elsewhere', async ({ page, context }) => {
  const sent = [];
  page.on('request', q => q.url().endsWith('/api/track') && sent.push(q.postDataJSON()));
  await page.goto('/app/');
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 18.9894, longitude: 73.1175, accuracy: 20 }); // Panvel station side
  await page.getByRole('button', { name: 'Find my location' }).click();
  await expect(page.getByRole('dialog')).toContainText(/Readitorium Panvel, about 1\.\d km away/);
  await expect.poll(() => sent.find(e => e.name === 'elsewhere')).toMatchObject({ lat: 18.989, lng: 73.118 }); // rough, not exact
  await page.getByRole('button', { name: 'Ask us to deliver in your area' }).click();
  await page.getByLabel('Society or building, and area').fill('Green Park, Kharghar');
  await page.getByLabel('Pincode').fill('410210');
  await page.getByRole('button', { name: 'Send request' }).click();
  await expect(page.locator('#toast')).toContainText('saved your request');
  await expect(page.getByRole('dialog')).toBeHidden();
  await context.setGeolocation({ latitude: 19.0034, longitude: 73.1328, accuracy: 20 }); // one of its buildings
  await page.goto('/app/?tab=account');
  await page.goto('/app/');
  await expect(page.getByRole('button', { name: 'Balaji Symphony' })).toBeVisible(); // recognised without asking again
});

// These two share the next open day's menu: the first swaps a dish in and out of it, the second orders every dish on it.
test.describe('the next open day’s menu', () => {
  test.describe.configure({ mode: 'default' }); // one after the other
  test('a dish the chef adds is on the website and in the app, until he takes it off', async ({ page, browser }) => {
    const problems = [];
    page.on('pageerror', e => problems.push(String(e)));
    page.on('console', m => m.type() === 'error' && problems.push(m.text()));
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/app/?tab=account');
    await page.getByRole('button', { name: 'Sign in with your mobile' }).click();
    await signIn(page, '9876500003');
    await page.getByRole('link', { name: 'Chef console' }).click();
    await page.getByRole('button', { name: 'Menu', exact: true }).click();
    await page.getByRole('button', { name: 'Add a dish' }).click();
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
    expect(violations.map(v => v.id)).toEqual([]);
    await fillDish(page);
    await expect(page.locator('.line', { hasText: 'Thalipeeth' })).toContainText('₹95');
    for (let i = 0; i < 7; i++) { // on the menu every day, whatever day the test runs
      const saved = page.waitForResponse('**/api/kitchen/settings');
      await page.locator(`#wk${i}-add`).selectOption({ label: 'Thalipeeth' }); await saved;
    }

    const guest = await (await browser.newContext({ timezoneId: 'Asia/Kolkata', reducedMotion: 'reduce' })).newPage();
    await guest.goto('http://91kitchen.localhost:4192/');
    const card = guest.locator('.dish', { hasText: 'Thalipeeth' });
    await card.scrollIntoViewIfNeeded();
    await expect.poll(() => card.locator('img').evaluate(i => i.naturalWidth)).toBeGreaterThan(0);
    await card.getByRole('button').click();
    await guest.getByRole('link', { name: 'Checkout' }).click();
    await expect(guest.locator('.line')).toContainText('Thalipeeth');

    await expect(page.getByRole('button', { name: 'Edit Thalipeeth' })).toBeVisible();
    for (let i = 0; i < 7; i++) { const saved = page.waitForResponse('**/api/kitchen/settings'); await page.locator('.picks').filter({ has: page.locator(`#wk${i}-0`) }).getByRole('button', { name: /^Remove Thalipeeth/ }).click(); await saved; }
    await page.getByRole('button', { name: 'Edit Thalipeeth' }).click();
    await page.getByRole('button', { name: 'Take off the menu' }).click();
    await expect(page.locator('.line', { hasText: 'Thalipeeth' })).toContainText('off the menu');
    await guest.reload();
    await expect(guest.locator('.line')).toContainText('no longer on the menu');
    await guest.goto('http://91kitchen.localhost:4192/');
    await expect(guest.locator('.dish')).toHaveCount(7);
    expect(problems).toEqual([]);
  });

  test('Cashfree: leaves for the payment page and comes back to a paid order', async ({ page }) => {
    let payment;
    await page.route('**/api/checkout', async route => {
      const res = await route.fetch(), body = await res.json(); payment = body.payment;
      await route.fulfill({ response: res, json: { ...body, cashfree: { session: 'session_1', mode: 'sandbox' } } });
    });
    await page.route('https://sdk.cashfree.com/js/v3/cashfree.js', route => route.fulfill({ contentType: 'text/javascript',
      body: `window.Cashfree = ({ mode }) => ({ checkout: async o => { location.href = '/app/?payment=${payment}&was=' + [mode, o.paymentSessionId, o.redirectTarget]; return { redirect: true }; } });` }));
    await page.goto('/app/?cart=pohe,aappe,idli,upma,paratha,ghaavan,palak'); // whichever are on the menu that day
    await page.getByLabel('Delivery location').selectOption('Readitorium Panvel');
    await page.getByLabel('Flat and wing, or desk').fill('Desk 12');
    await page.getByLabel('Flat and wing, or desk').blur();
    await page.getByRole('button', { name: /^Pay ₹/ }).click();
    const back = page.waitForURL(/payment=.*was=sandbox,session_1,_self/);
    await signIn(page, '9000000031');
    await back;
    await expect(page.getByRole('heading', { name: /^Paid ₹/ })).toBeVisible();
    await page.getByRole('button', { name: 'Track my orders' }).click();
    await expect(page.locator('.oc').first()).toContainText('Awaiting chef');
    expect(page.url()).not.toContain('payment=');
  });

  test('Razorpay: a failed payment says why, and a paid one sends its proof to the server', async ({ page }) => {
    let proof;
    await page.route('**/api/checkout', async route => {
      const res = await route.fetch();
      await route.fulfill({ response: res, json: { ...await res.json(), razorpay: { key: 'rzp_test_x', order_id: 'order_1', amount: 100, currency: 'INR' } } });
    });
    await page.route('**/api/checkout/confirm', route => { proof = route.request().postDataJSON(); return route.continue(); });
    await page.route('https://checkout.razorpay.com/v1/checkout.js', route => route.fulfill({ contentType: 'text/javascript',
      body: `let n = 0; window.Razorpay = class { constructor(o) { this.o = o; } on(name, f) { this[name] = f; } open() {
        if (n++) return this.o.handler({ razorpay_order_id: this.o.order_id, razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' });
        this['payment.failed']({ error: { description: 'Your bank said no.' } }); this.o.modal.ondismiss(); } };` }));
    await page.goto('/app/?cart=pohe,aappe,idli,upma,paratha,ghaavan,palak');
    await page.getByLabel('Delivery location').selectOption('Readitorium Panvel');
    await page.getByLabel('Flat and wing, or desk').fill('Desk 12');
    await page.getByLabel('Flat and wing, or desk').blur();
    const payButton = page.getByRole('button', { name: /^Pay ₹/ });
    await payButton.click();
    await signIn(page, '9000000033');
    await expect(page.getByRole('heading', { name: 'Payment not completed' })).toBeVisible();
    await expect(page.locator('#sheet')).toContainText('Your bank said no.');
    expect(proof).toBeUndefined();
    await page.getByRole('button', { name: 'Back' }).click();
    await payButton.click();
    await expect(page.getByRole('heading', { name: /^Paid ₹/ })).toBeVisible();
    expect(proof).toMatchObject({ razorpay_order_id: 'order_1', razorpay_payment_id: 'pay_1', razorpay_signature: 'sig' });
  });
});

test('location tells the two delivery places apart', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 18.9982, longitude: 73.1257, accuracy: 20 });
  await page.goto('/app/');
  await expect(page.getByRole('button', { name: 'Readitorium Panvel' })).toBeVisible();
});

test('a new code can be requested after 30 seconds', async ({ page }) => {
  let sent = 0;
  await page.route('**/api/login/code', route => { sent++; return route.fulfill({ json: { sent: true, state: { user: null } } }); }); // no real codes, so the server's own limits stay out of it
  await page.clock.install();
  await page.goto('/app/?tab=account');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await page.getByLabel('Mobile number').fill('9000000032');
  await page.getByRole('button', { name: 'Send code' }).click();
  const again = page.getByRole('button', { name: /^Resend code/ });
  await expect(again).toBeDisabled(); await expect(again).toHaveText(/in \d+s/);
  await page.clock.runFor(31_000);
  await expect(again).toBeEnabled(); await expect(again).toHaveText('Resend code');
  await again.click();
  await expect(page.locator('#toast')).toContainText('New code sent');
  await expect(again).toBeDisabled();
  expect(sent).toBe(2);
});

test('the admin sees where visitors stop and where people want delivery', async ({ page }) => {
  await page.request.post('/api/track', { data: { visit: 'a'.repeat(32), name: 'elsewhere', lat: 19.2, lng: 72.97 } });
  await page.request.post('/api/area-request', { data: { place: 'Lake View, Thane', pincode: '400601', phone: '9000000061' } });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('http://admin.91kitchen.localhost:4192/');
  await page.getByLabel('Mobile number').fill('9876500002');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Verify & continue' }).click();
  await expect(page.getByRole('heading', { name: 'Where visitors stop' })).toBeVisible();
  await page.getByRole('button', { name: '30 days' }).click();
  await expect(page.getByRole('button', { name: '30 days' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Opened the site or app')).toBeVisible();
  await expect(page.locator('.line', { hasText: 'Lake View, Thane' })).toContainText('400601');
  await expect(page.locator('a[href*="maps?q=19.2,72.97"]')).toBeVisible();
  expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.map(x => `${x.id}: ${x.nodes.map(n => n.target).join(' | ')}`)).toEqual([]);
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`).toBeLessThanOrEqual(0);
  }
  await page.setViewportSize({ width: 412, height: 900 });
  await page.locator('.panel', { hasText: 'Where visitors stop' }).screenshot({ path: 'test-results/visitors.png' });
  await page.locator('.panel', { hasText: 'Where people want delivery' }).screenshot({ path: 'test-results/demand.png' });
  await page.getByRole('button', { name: 'Remove the request for Lake View, Thane' }).click();
  await page.getByRole('button', { name: 'Remove for good' }).click();
  await expect(page.getByRole('button', { name: 'Remove the request for Lake View, Thane' })).toHaveCount(0);
});

test('a notification carries our logo, not the browser’s', async ({ playwright }) => {
  const browser = await playwright.chromium.launch({ channel: 'chromium' }); // the whole browser: the small headless one never allows notifications
  const context = await browser.newContext(), page = await context.newPage();
  await context.grantPermissions(['notifications']);
  await page.goto('http://localhost:4192/app/'); // service workers need https or localhost
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.ready).active.state)).toBe('activated'); // ready comes a little before that
  const cdp = await context.newCDPSession(page), ids = [];
  cdp.on('ServiceWorker.workerRegistrationUpdated', e => ids.push(...e.registrations.map(r => r.registrationId)));
  await cdp.send('ServiceWorker.enable');
  await expect.poll(() => ids.length).toBeGreaterThan(0);
  const deliver = () => cdp.send('ServiceWorker.deliverPushMessage', { origin: 'http://localhost:4192', registrationId: ids[0], data: JSON.stringify({ title: 'On the way', body: 'Upma is out for delivery.', url: '/app/?tab=orders', tag: 'order-1' }) });
  // A busy machine can lose the first one. The tag makes a repeat replace it, so there is still only one.
  const shown = async () => { await deliver(); await page.waitForTimeout(250); return page.evaluate(async () => (await (await navigator.serviceWorker.ready).getNotifications()).map(n => ({ title: n.title, body: n.body, icon: n.icon, badge: n.badge, url: n.data.url }))); };
  await expect.poll(shown).toEqual([{ title: 'On the way', body: 'Upma is out for delivery.', icon: 'http://localhost:4192/icons/icon-192.png', badge: 'http://localhost:4192/icons/badge-96.png', url: '/app/?tab=orders' }]);
  // The badge is white on nothing: Android uses only its shape, and anything solid turns into a blank square.
  const corner = await page.evaluate(async () => { const i = new Image(); i.src = '/icons/badge-96.png'; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); const a = x.getImageData(0, 0, 96, 96).data; let clear = 0, white = 0; for (let k = 0; k < a.length; k += 4) a[k + 3] < 20 ? clear++ : a[k] > 250 && a[k + 3] > 235 && white++; return { w: i.width, clear: clear / 9216, white: white / 9216 }; });
  expect(corner.w).toBe(96); expect(corner.clear).toBeGreaterThan(.1); expect(corner.white).toBeGreaterThan(.4);
  await browser.close();
});

test('reminders: notifications on this phone, and the menu on WhatsApp', async ({ page }) => {
  // Headless Chromium has no push service, so the browser's side is stood in for. The server's side is real.
  await page.addInitScript(() => {
    const p256dh = 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth = 'tBHItJI5svbpez7KI4CCXg';
    Notification.requestPermission = async () => 'granted';
    Object.defineProperty(Notification, 'permission', { get: () => 'default' });
    const make = () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/e2e', toJSON: () => ({ endpoint: 'https://fcm.googleapis.com/fcm/send/e2e', keys: { p256dh, auth } }), unsubscribe: async () => { sessionStorage.removeItem('sub'); return true; } });
    PushManager.prototype.getSubscription = async () => sessionStorage.getItem('sub') ? make() : null; // kept across reloads, as a browser does
    PushManager.prototype.subscribe = async o => { if (o.applicationServerKey.length !== 65) throw new Error('bad key'); sessionStorage.setItem('sub', '1'); return make(); };
  });
  const sent = [];
  page.on('request', r => r.url().includes('/api/push') && sent.push([new URL(r.url()).pathname, r.postDataJSON()]));
  await page.goto('/app/?tab=account');
  await page.getByRole('button', { name: 'Sign in with your mobile' }).click();
  await signIn(page, '9000000061');
  const push = page.getByRole('button', { name: /Notifications on this phone/ }), wa = page.getByRole('button', { name: /Menu and news on WhatsApp/ }), orders = page.getByRole('button', { name: /Order updates on WhatsApp/ });
  await expect(push).toHaveAttribute('aria-pressed', 'false');
  await expect(orders).toContainText('+91 9000000061');
  await push.click();
  await expect(page.locator('#toast')).toContainText('Notifications are on');
  await expect(push).toHaveAttribute('aria-pressed', 'true');
  await wa.click();
  await expect(page.locator('#toast')).toContainText('Tomorrow’s menu comes on WhatsApp in the evening');
  await expect(wa).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Sundays only' }).click();
  await expect(page.getByRole('button', { name: 'Sundays only' })).toHaveAttribute('aria-pressed', 'true');
  await orders.click();
  await expect(orders).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(wa).toHaveAttribute('aria-pressed', 'true'); // kept by the server
  await expect(orders).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Sundays only' })).toHaveAttribute('aria-pressed', 'true');
  await expect(push).toHaveAttribute('aria-pressed', 'true');
  await push.click();
  await expect(push).toHaveAttribute('aria-pressed', 'false');
  expect(sent.map(s => s[0])).toEqual(['/api/push', '/api/push/off']);
  expect(sent[0][1]).toEqual({ endpoint: 'https://fcm.googleapis.com/fcm/send/e2e', keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } });
  const { violations } = await new AxeBuilder({ page }).include('.box').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  expect(violations.map(v => v.id)).toEqual([]);
  const { layoutFaults } = await import('./layout.js');
  expect(await layoutFaults(page)).toEqual([]);
});

test('the chef console on its own address: one sign-in, and links both ways', async ({ page }) => {
  // Signed in on the chef address first, then the shop knows him too.
  await page.goto('http://chef.91kitchen.localhost:4192/');
  await expect(page.getByRole('heading', { name: 'Chef login' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign in with your mobile' }).click();
  await signIn(page, '9876500003');
  await expect(page.getByRole('navigation', { name: 'Chef' })).toBeVisible();
  const cookies = await page.context().cookies();
  expect(cookies.filter(c => c.name.includes('session')).map(c => [c.name, c.domain, c.httpOnly])).toEqual([['shared-session', '.91kitchen.localhost', true]]);
  await page.getByRole('link', { name: 'Customer app' }).click();
  await expect(page).toHaveURL('http://91kitchen.localhost:4192/app/?tab=account');
  await expect(page.getByText('+91 9876500003', { exact: true })).toBeVisible(); // no second sign-in
  await page.getByRole('link', { name: 'Chef console' }).click();
  await expect(page.getByRole('navigation', { name: 'Chef' })).toBeVisible();
  const { layoutFaults } = await import('./layout.js');
  for (const width of [320, 412]) { await page.setViewportSize({ width, height: 800 }); expect(await layoutFaults(page), `${width}px`).toEqual([]); }

  // A customer on the chef address is told why, and can sign out there.
  const other = await (await page.context().browser().newContext({ timezoneId: 'Asia/Kolkata' })).newPage();
  await other.goto('http://chef.91kitchen.localhost:4192/');
  await other.getByRole('button', { name: 'Sign in with your mobile' }).click();
  await signIn(other, '9000000082');
  await expect(other.getByText('+91 9000000082 isn’t a chef’s number')).toBeVisible();
  await other.getByRole('button', { name: 'Sign out' }).click();
  await expect(other.getByRole('button', { name: 'Sign in with your mobile' })).toBeVisible();
  await other.goto('http://91kitchen.localhost:4192/app/?tab=account');
  await expect(other.getByRole('button', { name: 'Sign in with your mobile' })).toBeVisible(); // signed out of both
  // The admin panel never takes the shop's sign-in.
  await page.goto('http://admin.91kitchen.localhost:4192/');
  await expect(page.getByLabel('Mobile number')).toBeVisible();
});

test('a customer reviews a delivered breakfast, and the admin finds them, their messages and the review', async ({ page, browser }) => {
  const problems = [];
  page.on('pageerror', e => problems.push(String(e)));
  const axe = async () => expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.map(x => `${x.id}: ${x.nodes.map(n => n.target).join(' | ')}`)).toEqual([]);
  const fits = async what => { for (const width of [320, 412, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${what} ${width}px`).toBeLessThanOrEqual(0);
    expect(await layoutFaults(page), `${what} ${width}px`).toEqual([]);
    if (width === 412 || width === 1280) await page.screenshot({ path: `test-results/${what}-${width}.png` });
  } await page.setViewportSize({ width: 412, height: 900 }); };
  const shop = 'http://91kitchen.localhost:4192/', chef = await (await browser.newContext({ baseURL: shop })).request;
  const post = async (r, path, data) => { const x = await r.post(shop + 'api/' + path, { data }); expect(x.status(), path).toBe(200); return x.json(); };
  await post(chef, 'login/code', { phone: '9876500003' });
  const { state } = await post(chef, 'login/verify', { phone: '9876500003', code: '123456' });
  const date = Object.keys(state.booked).map(k => k.split('|')[0]).sort().at(-1), dish = (state.edits[date + '|breakfast']?.dishes || state.week[new Date(date + 'T00:00').getDay()])[0];
  const { result: id } = await post(chef, 'kitchen/order', { phone: '9000000141', name: 'Rekha Review', dish, qty: 1, date });
  for (const status of ['preparing', 'out', 'delivered']) await post(chef, 'kitchen/move', { id, status });

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/app/?tab=account');
  await page.getByRole('button', { name: 'Sign in with your mobile' }).click();
  await signIn(page, '9000000141');
  await page.getByRole('button', { name: 'Orders' }).click();
  await page.getByRole('button', { name: /^History/ }).click();
  await axe(); await fits('app-stars');
  await page.locator('.oc').getByRole('button', { name: '4 out of 5' }).click();
  const box = page.getByRole('dialog');
  await expect(box.getByRole('button', { name: '4 out of 5' })).toHaveAttribute('aria-pressed', 'true');
  await box.getByRole('button', { name: '2 out of 5' }).click();
  await box.getByLabel('Tell us more').fill('Thoda thanda tha <b>');
  await axe(); await fits('app-review');
  await box.getByRole('button', { name: 'Send review' }).click();
  await expect(page.locator('.oc')).toContainText('You gave it 2 out of 5');
  await expect(page.locator('.oc')).toContainText('“Thoda thanda tha <b>”');

  await page.goto('http://admin.91kitchen.localhost:4192/');
  await signIn(page, '9876500002');
  await page.getByRole('button', { name: /^See \d+ pe/ }).click();
  await expect(page.getByRole('button', { name: 'Signed in, 7 days' })).toHaveAttribute('aria-pressed', 'true');
  const row = page.locator('.rows li', { hasText: 'Rekha Review' });
  await expect(row).toContainText('1 order');
  await axe(); await fits('customers');
  await page.getByLabel('Search by name or mobile number').fill('rekha');
  await expect(page.locator('.rows li')).toHaveCount(1);
  await row.getByRole('button', { name: /^Details of Rekha/ }).click();
  await expect(box).toContainText('Thoda thanda tha <b>'); await expect(box).toContainText(id);
  await axe(); await fits('customer');
  await box.getByRole('button', { name: 'Close' }).click();
  await page.getByRole('link', { name: 'Messages' }).click();
  await expect(page.getByRole('heading', { name: 'Message types' })).toBeVisible();
  await page.getByRole('button', { name: 'Replies' }).click();
  await expect(page.locator('#rows')).toContainText('Nothing matches.');
  await axe(); await fits('messages');
  await page.getByRole('link', { name: 'Reviews' }).click();
  await page.getByRole('button', { name: '3 stars or less' }).click();
  await expect(page.locator('.rows li', { hasText: 'Rekha Review' })).toContainText('In the app');
  await axe(); await fits('reviews');
  await page.reload();
  await expect(page.getByRole('link', { name: 'Reviews' })).toHaveAttribute('aria-current', 'page');
  await page.goBack();
  await expect(page.getByRole('link', { name: 'Messages' })).toHaveAttribute('aria-current', 'page');
  await page.context().clearCookies();
  await page.goto('http://chef.91kitchen.localhost:4192/');
  await page.getByRole('button', { name: 'Sign in with your mobile' }).click();
  await signIn(page, '9876500004');
  const said = page.locator('.box', { hasText: 'What customers said' });
  await expect(said).toContainText('Thoda thanda tha <b>'); await expect(said).not.toContainText('Rekha');
  expect((await new AxeBuilder({ page }).include('.line').withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.map(x => x.id)).toEqual([]);
  expect(problems).toEqual([]);
});
