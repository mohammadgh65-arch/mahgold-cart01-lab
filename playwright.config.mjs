import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests/CART-01',
  testMatch: 'cart01.spec.mjs',
  fullyParallel: false,
  forbidOnly: true,
  retries: 0,
  workers: 1,
  reporter: [
    ['list'],
    ['html', { outputFolder: 'artifacts/cart01-html-report', open: 'never' }]
  ],
  outputDir: 'artifacts/cart01-results',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.CART01_BASE_URL || 'http://127.0.0.1:4173',
    browserName: 'chromium',
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure'
  },
  webServer: {
    command: 'node scripts/cart01-static-server.mjs',
    url: 'http://127.0.0.1:4173/new-store/cart.html',
    reuseExistingServer: !process.env.CI,
    timeout: 10_000
  }
});
