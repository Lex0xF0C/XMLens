import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: 'e2e.spec.ts',
  fullyParallel: true,
  reporter: 'list',
  use: {
    baseURL: 'http://127.0.0.1:4173',
    browserName: 'chromium',
  },
  webServer: {
    command: 'npm run build:plain && npm run build:preact && npm run preview:all',
    url: 'http://127.0.0.1:4173/plain/',
    reuseExistingServer: !process.env.CI,
  },
});
