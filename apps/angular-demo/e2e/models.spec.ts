import type { Voice } from '@ember.ngo/speech-cascade';
import { expect, test, type Page } from '@playwright/test';

/** Opens the demo with one engine first in the order, and waits until it listens. */
async function startTalking(
  page: Page,
  runtime: string,
  kokoro = 'kokoro-wasm',
  voice = 'af_heart',
): Promise<void> {
  await page.addInitScript(
    ({ runtime, kokoro, voice }) => {
      const order = {
        recognition: [`whisper-base-${runtime}`],
        synthesis: [kokoro, 'kokoro-wasm'],
      };
      const options = { 'kokoro-wasm': { voice }, 'kokoro-webgpu': { voice } };
      localStorage.setItem(
        'speech-cascade',
        JSON.stringify({ order, options, listeningMode: 'push-to-talk' }),
      );
      // Chromium's headless shell crashes when asked about on-device recognition, so hide it.
      Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined });
    },
    { runtime, kokoro, voice },
  );
  await page.goto(kokoro === 'kokoro-webgpu' ? '/?kokoro-webgpu' : '/');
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
  await page.addLocatorHandler(page.getByRole('dialog'), (question) =>
    question.getByRole('button', { name: 'Yes' }).click(),
  );
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  // Each test downloads its own copy of the models.
  await expect(page.getByRole('button', { name: 'Done talking' })).toBeVisible({
    timeout: 300_000,
  });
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

/** The demo runs in development mode, where Angular lets a test look inside. */
const synthesis = (page: Page) =>
  page.evaluate(() => {
    const { ng } = window as unknown as { ng: { getComponent(element: Element): unknown } };
    const { voice } = ng.getComponent(document.querySelector('demo-root')!) as { voice: Voice };
    const { active, synthesis } = voice.snapshot;
    const verdict = synthesis.find(({ backend }) => backend.id === 'kokoro-webgpu')?.verdict;
    return { active: active.synthesis, webgpu: verdict };
  });

for (const [kokoro, speaker] of [
  ['kokoro-wasm', 'af_heart'],
  ['kokoro-wasm', 'bf_emma'],
  ['kokoro-webgpu', 'af_heart'],
] as const) {
  test(`Whisper understands what Kokoro says (${kokoro}, ${speaker})`, async ({ page }) => {
    if (kokoro === 'kokoro-webgpu') test.setTimeout(1_000_000);
    await checkKokoro(page, kokoro, speaker);
  });
}

async function checkKokoro(page: Page, kokoro: string, speaker: string): Promise<void> {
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
  await startTalking(page, 'webgpu', kokoro, speaker);
  await page.waitForTimeout(3500);
  await page.getByRole('button', { name: 'Done talking' }).click();
  await expect(said(page)).toContainText(/fellow america/i, { timeout: 20_000 });
  const talk = page.getByRole('button', { name: 'Talk', exact: true });
  // Time for the download, which is large for WebGPU.
  await expect(talk).toBeVisible({ timeout: kokoro === 'kokoro-webgpu' ? 600_000 : 300_000 });
  await expect(page.getByRole('alert')).toHaveCount(0);
  const seconds = await page.evaluate(() =>
    (window as unknown as { played: AudioBuffer[] }).played.reduce((s, b) => s + b.duration, 0),
  );

  await talk.click();
  await page.waitForTimeout(seconds * 1000 + 1000);
  await page.getByRole('button', { name: 'Done talking' }).click();
  await expect(said(page).nth(1)).toContainText(/you said.*fellow america/i, { timeout: 20_000 });
  const { active, webgpu } = await synthesis(page);
  const heard = await said(page).nth(1).innerText();
  console.log(`${active}, ${speaker}: ${seconds.toFixed(1)} s, heard as`, heard);
  // On a GPU that computes broken audio, the WASM model must have taken over, as it did above.
  const reason = webgpu?.status === 'unavailable' ? webgpu.reason : undefined;
  const broken = reason?.code === 'failed' && /broken audio/.test(reason.message);
  if (kokoro === 'kokoro-webgpu' && broken) {
    expect(active).toBe('kokoro-wasm');
    test.skip(true, 'This GPU computes broken audio. Falling back to WASM worked');
  }
  expect(active).toBe(kokoro);
}
