import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { layoutFaults } from './layout.js';

test('admin signs in, adds chefs, and adds and switches a delivery location', async ({ page }) => {
  const problems = [];
  page.on('pageerror', e => problems.push(String(e)));
  page.on('console', m => m.type() === 'error' && problems.push(m.text()));
  const axe = async () => expect((await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze()).violations.map(v => `${v.id}: ${v.nodes.map(n => n.target).join(' | ')}`)).toEqual([]);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await axe();
  await page.getByLabel('Mobile number').fill('9876500002');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel('6-digit code').fill('123456');
  await page.getByRole('button', { name: 'Verify & continue' }).click();
  await expect(page.getByRole('heading', { name: 'Delivery locations' })).toBeVisible();

  await page.getByRole('button', { name: 'Edit Shreeraj Gharat' }).click();
  await page.getByLabel('Mobile number').fill('98765 00003');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('section', { hasText: 'Chefs' }).locator('.line', { hasText: 'Shreeraj' }).first()).toContainText('9876500003');
  await page.getByRole('button', { name: 'Add a chef' }).click();
  await page.getByLabel('Name').fill('Second Chef');
  await page.getByLabel('Mobile number').fill('9876500004');
  await page.getByRole('button', { name: 'Add chef' }).click();
  await expect(page.locator('.line', { hasText: 'Second Chef' })).toBeVisible();

  await page.getByRole('button', { name: 'Add an admin' }).click();
  await axe();
  await page.getByLabel('Name').fill('Second Admin');
  await page.getByLabel('Mobile number').fill('98765 00009');
  await page.getByRole('button', { name: 'Add admin' }).click();
  await expect(page.locator('.line', { hasText: 'Second Admin' })).toContainText('9876500009');
  await expect(page.locator('.line', { hasText: 'Owner (you)' }).getByRole('button')).toHaveCount(0); // can't be removed
  await page.getByRole('button', { name: 'Remove Second Admin as admin' }).click();
  await page.getByRole('button', { name: 'Remove admin' }).click();
  await expect(page.locator('.line', { hasText: 'Second Admin' })).toHaveCount(0);

  await page.getByRole('button', { name: 'Add a location' }).click();
  await axe();
  await page.getByLabel('Name customers see').fill('Second Society');
  await page.getByLabel('Street and locality').fill('Sector 5, Kharghar');
  await page.getByLabel('Pincode').fill('410210');
  await page.getByLabel('Position').fill('somewhere in Panvel');
  await page.getByRole('button', { name: 'Add and turn on' }).click();
  await expect(page.locator('#toast')).toContainText('two numbers');
  await page.getByLabel('Google Maps link').fill('https://www.google.com/maps/place/Elsewhere/@19.1,73.2,14z/data=!8m2!3d19.0471!4d73.0699');
  await page.getByLabel('Google Maps link').blur();
  await expect(page.getByLabel('Position')).toHaveValue('19.0471, 73.0699');
  await expect(page.getByLabel('Name customers see')).toHaveValue('Second Society'); // keeps what was typed
  await page.getByRole('button', { name: 'Add and turn on' }).click();
  const on = page.getByRole('button', { name: 'Deliver to Second Society' });
  await expect(on).toHaveAttribute('aria-pressed', 'true');
  await on.click();
  await expect(on).toHaveAttribute('aria-pressed', 'false');
  await page.getByRole('button', { name: 'Edit Second Society' }).click();
  await page.getByRole('button', { name: 'Remove this location' }).click();
  await page.getByRole('button', { name: 'Remove for good' }).click();
  await expect(page.getByRole('button', { name: 'Edit Second Society' })).toHaveCount(0);
  await expect(page.getByText('Readitorium Panvel')).toBeVisible();
  await axe();
  for (const width of [320, 768, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${width}px`).toBeLessThanOrEqual(0);
    expect(await layoutFaults(page), `${width}px`).toEqual([]);
  }
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Admin sign in' })).toBeVisible();
  expect(problems).toEqual([]);
});

test('a new code can be requested after 30 seconds', async ({ page }) => {
  let sent = 0;
  await page.route('**/api/login/code', route => { sent++; return route.fulfill({ json: { sent: true, state: { user: null } } }); }); // no real codes, so the server's own limits stay out of it
  await page.clock.install();
  await page.goto('./');
  await page.getByLabel('Mobile number').fill('9876500002');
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
