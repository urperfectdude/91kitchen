import { defineConfig, devices } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export default defineConfig({
  testDir: 'tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? undefined : 4,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: 'http://localhost:4191/91kitchen/', timezoneId: 'Asia/Kolkata', locale: 'en-IN', trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', testMatch: 'site.spec.js', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', testMatch: 'site.spec.js', use: { ...devices['Pixel 7'] } },
    { name: 'admin', testMatch: 'admin.spec.js', use: { ...devices['Pixel 7'], baseURL: 'http://admin.91kitchen.localhost:4192/' } }, // adds the chefs the next project signs in as
    { name: 'droplet', dependencies: ['admin'], testMatch: 'live.spec.js', use: { ...devices['Pixel 7'], baseURL: 'http://91kitchen.localhost:4192/' } }, // the real server
  ],
  webServer: [
    { command: 'npm run dev', url: 'http://localhost:4191/91kitchen/', reuseExistingServer: false },
    { command: 'npm run dev:api', url: 'http://localhost:4192/api/health', reuseExistingServer: false,
      env: { NODE_ENV: 'test', PAYMENTS: 'simulated', TEST_OTP: '123456', PORT: '4192', DATA_DIR: mkdtempSync(join(tmpdir(), '91k-e2e-')), ADMIN_PHONES: '9876500002',
        // Real addresses, so the browser shares the sign-in between the shop and the chef console as it does live.
        SITE_URL: 'http://91kitchen.localhost:4192', ADMIN_URL: 'http://admin.91kitchen.localhost:4192', CHEF_URL: 'http://chef.91kitchen.localhost:4192',
        // WhatsApp switched on, with Twilio pointed nowhere: nothing is ever sent.
        TWILIO_API_URL: 'http://127.0.0.1:9', TWILIO_API_KEY: 'AC' + '0'.repeat(32), TWILIO_API_SECRET: 'x', TWILIO_WHATSAPP_FROM: '+15550000000', TWILIO_WHATSAPP_TEMPLATE: 'HX' + '0'.repeat(32) } },
  ],
});
