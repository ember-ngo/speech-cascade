import { expect, test, type Page } from '@playwright/test';

/** Opens the demo with one engine first in the order, and waits until it listens. */
async function startTalking(page: Page, runtime: string): Promise<void> {
  await page.addInitScript((runtime) => {
    const order = { recognition: [`whisper-base-${runtime}`], synthesis: ['kokoro-wasm'] };
    localStorage.setItem(
      'speech-cascade',
      JSON.stringify({ order, listeningMode: 'push-to-talk' }),
    );
    // Chromium's headless shell crashes when asked about on-device recognition, so hide it.
    Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined });
  }, runtime);
  await page.goto('/');
  if (runtime === 'webgpu') {
    const usable = await page.evaluate(async () => {
      const { gpu } = navigator as unknown as {
        gpu?: { requestAdapter(): Promise<{ features: Set<string> } | null> };
      };
      return (await gpu?.requestAdapter())?.features.has('shader-f16') ?? false;
    });
    test.skip(!usable, 'This machine has no suitable GPU');
  }
  // Agree to each large download as its question appears.
  await page.addLocatorHandler(page.getByRole('region', { name: 'Question' }), (question) =>
    question.getByRole('button', { name: 'Yes' }).click(),
  );
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Done talking' })).toBeVisible({ timeout: 60_000 });
}

/** Drops the headers that the demo's server sends, because most apps will not have them. */
async function withoutThreads(page: Page): Promise<void> {
  await page.route('/', async (route) => {
    const response = await route.fetch();
    const headers = Object.entries(response.headers());
    await route.fulfill({
      response,
      headers: Object.fromEntries(headers.filter(([name]) => !name.startsWith('cross-origin'))),
    });
  });
}

const said = (page: Page) => page.getByRole('listitem').filter({ hasText: 'You:' });

for (const runtime of ['wasm', 'webgpu']) {
  test(`Whisper understands recorded speech (${runtime})`, async ({ page }) => {
    if (runtime === 'wasm') await withoutThreads(page);
    await startTalking(page, runtime);
    // The recording lasts 11 seconds.
    await page.waitForTimeout(12_000);
    await page.getByRole('button', { name: 'Done talking' }).click();
    const stopped = Date.now();
    await expect(said(page)).toContainText(/ask not what your country can do for you/i, {
      timeout: 20_000,
    });
    console.log(`Whisper, ${runtime}: ${Date.now() - stopped} ms for 11 s of speech`);
  });
}

test('Whisper understands what Kokoro says', async ({ page }) => {
  // Records everything that is played, and uses it as the microphone the second time.
  await page.addInitScript(() => {
    const played: AudioBuffer[] = [];
    Object.assign(window, { played });
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.context instanceof AudioContext && this.buffer) played.push(this.buffer);
      return start.apply(this, args);
    };
    const devices = navigator.mediaDevices;
    const getUserMedia = devices.getUserMedia.bind(devices);
    let calls = 0;
    devices.getUserMedia = async (constraints) => {
      if (++calls === 1) return getUserMedia(constraints);
      const context = new AudioContext();
      const output = context.createMediaStreamDestination();
      let time = context.currentTime + 0.5;
      for (const buffer of [...played]) {
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(output);
        start.call(source, time);
        time += buffer.duration;
      }
      return output.stream;
    };
  });
  await startTalking(page, 'webgpu');
  await page.waitForTimeout(3500);
  await page.getByRole('button', { name: 'Done talking' }).click();
  await expect(said(page)).toContainText(/fellow america/i, { timeout: 20_000 });
  const talk = page.getByRole('button', { name: 'Talk', exact: true });
  await expect(talk).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('alert')).toHaveCount(0);
  const seconds = await page.evaluate(() =>
    (window as unknown as { played: AudioBuffer[] }).played.reduce((s, b) => s + b.duration, 0),
  );

  await talk.click();
  await page.waitForTimeout(seconds * 1000 + 1000);
  await page.getByRole('button', { name: 'Done talking' }).click();
  await expect(said(page).nth(1)).toContainText(/you said.*fellow america/i, { timeout: 20_000 });
  console.log(`Kokoro: ${seconds.toFixed(1)} s, heard as`, await said(page).nth(1).innerText());
});
