import { join } from 'node:path';

import { defineConfig, devices } from '@playwright/test';

const url = 'http://localhost:4210';
const speech = join(__dirname, 'e2e/fixtures/jfk.wav');

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env['CI'],
  use: { ...devices['Desktop Chrome'], baseURL: url },
  projects: [
    {
      name: 'fakes',
      testMatch: ['conversation.spec.ts', 'settings.spec.ts'],
      fullyParallel: true,
    },
    {
      // Downloads the real models and plays a recording as the microphone. See `pnpm e2e:models`.
      name: 'models',
      testMatch: 'models.spec.ts',
      timeout: 700_000,
      fullyParallel: true,
      use: {
        permissions: ['microphone'],
        launchOptions: {
          args: [
            '--use-fake-device-for-media-stream',
            '--use-fake-ui-for-media-stream',
            `--use-file-for-fake-audio-capture=${speech}%noloop`,
            '--enable-unsafe-webgpu',
            '--enable-features=Vulkan',
            '--use-angle=vulkan',
          ],
        },
      },
    },
  ],
  webServer: {
    command: 'pnpm start --port 4210',
    url,
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
