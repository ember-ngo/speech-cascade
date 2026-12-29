import { expect, test } from '@playwright/test';

for (const model of ['whisper-base-wasm', 'whisper-base-webgpu']) {
  test(`${model} transcribes real speech`, async ({ page }) => {
    await page.addInitScript((id) => {
      const settings = {
        order: { recognition: [id] },
        listeningMode: 'push-to-talk',
      };
      localStorage.setItem('speech-cascade', JSON.stringify(settings));
      // Chromium's headless shell crashes when asked about on-device recognition, so hide it.
      Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined });
    }, model);
    await page.goto('/');
    if (model.endsWith('webgpu')) {
      const usable = await page.evaluate(async () => {
        const { gpu } = navigator as unknown as {
          gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> };
        };
        return (await gpu?.requestAdapter())?.features.has('shader-f16') ?? false;
      });
      test.skip(!usable, 'This machine has no suitable GPU');
    }

    const status = page.getByRole('status');
    await page.getByRole('button', { name: 'Talk', exact: true }).click();
    // The WebGPU download is over 100 MB, so the user is asked first.
    const yes = page.getByRole('button', { name: 'Yes' });
    await expect(yes.or(page.getByRole('progressbar'))).toBeVisible();
    if (await yes.isVisible()) await yes.click();
    const loading = Date.now();
    await expect(status).toContainText(/listening|error/, { timeout: 90_000 });
    await expect(page.getByRole('alert')).toHaveCount(0);
    const loaded = Date.now();
    // The recording lasts 11 seconds.
    await page.waitForTimeout(12_000);
    await page.getByRole('button', { name: 'Done talking' }).click();
    const stopped = Date.now();
    await expect(page.getByRole('listitem').filter({ hasText: 'You:' })).toContainText(
      /ask not what your country can do for you/i,
      { timeout: 20_000 },
    );
    console.log(
      `${model}: loaded in ${loaded - loading} ms, transcribed in ${Date.now() - stopped} ms`,
    );
  });
}
