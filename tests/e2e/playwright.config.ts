import { defineConfig, devices } from '@playwright/test';

const isCi = Boolean(
  (
    globalThis as {
      readonly process?: { readonly env?: { readonly CI?: string } };
    }
  ).process?.env?.CI,
);

export default defineConfig({
  testDir: '.',
  testMatch: /\.spec\.ts$/,
  fullyParallel: true,
  ...(isCi ? { workers: 1 } : {}),
  retries: 0,
  reporter: [['list'], ['html', { open: 'never', outputFolder: '../../playwright-report' }]],
  outputDir: '../../test-results',
  use: {
    baseURL: 'http://127.0.0.1:3000/',
    trace: 'on-first-retry',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    { name: 'webkit', use: { ...devices['Desktop Safari'] } },
  ],
  webServer: {
    command: 'npx vite preview --host 127.0.0.1 --port 3000',
    cwd: '../..',
    url: 'http://127.0.0.1:3000/',
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
