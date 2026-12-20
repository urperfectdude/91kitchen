import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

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
  await page.locator('[data-add=ghaavan]').click();
  await page.getByRole('link', { name: 'Checkout' }).click();
  await expect(page.getByText('Aarav')).toHaveCount(0); // no sample people or orders in the real app
  await expect(page.getByRole('navigation', { name: 'Preview as' })).toBeHidden();
  await page.getByLabel('Address').fill('1 Hill Road, Bandra West');
  await page.getByLabel('Pincode').fill('400050');
  await page.getByLabel('Pincode').blur();
  const payButton = page.getByRole('button', { name: /^Pay ₹/ });
  await payButton.click();
  await signIn(page, '9000000001'); // paying continues straight after signing in
  await expect(page.getByRole('heading', { name: /^Paid ₹/ })).toBeVisible();
  await page.getByRole('button', { name: 'Track my orders' }).click();
  const order = page.locator('.oc', { hasText: 'Ghaavan Chutney' });
  await expect(order).toContainText('Awaiting chef');
  await page.reload();
  await expect(order).toContainText('Awaiting chef'); // still signed in, order on the server

  const staff = await (await browser.newContext({ timezoneId: 'Asia/Kolkata' })).newPage();
  await staff.goto('http://localhost:4192/app/?tab=account');
  await staff.getByRole('button', { name: 'Sign in with your mobile' }).click();
  await signIn(staff, '9876500002');
  await staff.getByRole('button', { name: 'Chef', exact: true }).click();
  // After 8 PM the order is for the day after tomorrow.
  const row = staff.locator('.kord', { hasText: 'Ghaavan' }), later = staff.locator('.dates button', { hasText: '•' }).first();
  if (!await row.count()) await later.click();
  await expect(row).toContainText('1 Hill Road');
  await row.getByRole('button', { name: 'Accept' }).click();
  await expect(row).toContainText('Accepted');

  await page.reload();
  await expect(order).toContainText('Accepted');
  await order.getByRole('button', { name: 'Cancel' }).click();
  await page.getByRole('button', { name: 'Yes, cancel and refund' }).click();
  await page.getByRole('button', { name: /^History/ }).click();
  await expect(order).toContainText('Cancelled · refunded');
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await page.getByRole('button', { name: 'Orders' }).click();
  await expect(page.locator('.oc')).toHaveCount(0);
  expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('Hill Road'); // nothing personal left behind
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
  await page.getByLabel('Delivery address').fill('2 Linking Road');
  await page.getByLabel('Pincode').fill('400050');
  await page.getByLabel('Pincode').blur();
  await page.goto('/app/?plan=weekly');
  await page.getByRole('button', { name: /& start$/ }).click();
  await expect(page.getByRole('heading', { name: /^Paid ₹/ })).toBeVisible();
  await page.getByRole('button', { name: 'Track my orders' }).click();
  await expect(page.getByRole('button', { name: 'Upcoming (7)' })).toBeVisible();
});
