const { defineConfig } = require('@playwright/test');
module.exports = defineConfig({
  testDir: './e2e', testMatch: '**/*.spec.cjs', fullyParallel: false, workers: 1,
  timeout: 90000, globalTimeout: 10 * 60 * 1000, expect: { timeout: 10000 },
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    browserName: 'chromium', headless: true, viewport: { width: 1600, height: 900 },
    trace: 'retain-on-failure', screenshot: 'only-on-failure',
    launchOptions: process.env.E2E_CHROME_PATH ? { executablePath: process.env.E2E_CHROME_PATH } : {},
  },
});
