import { defineConfig, devices } from '@playwright/test';

const url = 'http://localhost:4210';

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env['CI'],
  use: { baseURL: url },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  webServer: {
    command: 'pnpm start --port 4210',
    url,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
