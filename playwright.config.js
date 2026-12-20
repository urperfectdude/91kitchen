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
    { name: 'admin', testMatch: 'admin.spec.js', use: { ...devices['Pixel 7'], baseURL: 'http://admin.localhost:4192/' } }, // adds the chefs the next project signs in as
    { name: 'droplet', dependencies: ['admin'], testMatch: 'live.spec.js', use: { ...devices['Pixel 7'], baseURL: 'http://localhost:4192/' } }, // the real server
  ],
  webServer: [
    { command: 'npm run dev', url: 'http://localhost:4191/91kitchen/', reuseExistingServer: false },
    { command: 'npm run dev:api', url: 'http://localhost:4192/api/health', reuseExistingServer: false,
      env: { NODE_ENV: 'test', TEST_OTP: '123456', PORT: '4192', DATA_DIR: mkdtempSync(join(tmpdir(), '91k-e2e-')), ADMIN_PHONES: '9876500002' } },
  ],
});
