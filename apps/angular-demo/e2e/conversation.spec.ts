import { expect, test, type Page } from '@playwright/test';

/** Test browsers have no speech engine, so this replaces the engine and keeps the rest real. */
async function fakeSpeech(page: Page): Promise<void> {
  // Use the stand-in first, and keep the real models from downloading.
  await page.route(/huggingface\.co|jsdelivr\.net/, (route) => route.abort());
  await page.addInitScript(() => {
    const settings = { order: { recognition: ['browser-default'] } };
    localStorage['speech-cascade'] ??= JSON.stringify(settings);
    class Recognition {
      onresult?: (event: object) => void;
      onend?: () => void;
      start(): void {
        Object.assign(window, {
          hear: (transcript: string) => {
            this.onresult?.({ results: [[{ transcript }]] });
            this.onend?.();
          },
        });
      }
      stop(): void {
        this.onend?.();
      }
      abort(): void {
        this.onend?.();
      }
    }
    const voice = { voiceURI: 'v', name: 'Test', lang: 'en-US', localService: true, default: true };
    class Utterance {
      onend?: () => void;
      constructor(readonly text: string) {}
    }
    const synthesis = {
      getVoices: () => [voice],
      speak: (utterance: Utterance) =>
        Object.assign(window, { finishSpeaking: () => utterance.onend?.() }),
      cancel: () => undefined,
    };
    const define = (name: string, value: unknown) =>
      Object.defineProperty(window, name, { value, configurable: true });
    define('SpeechRecognition', Recognition);
    define('SpeechSynthesisUtterance', Utterance);
    define('speechSynthesis', synthesis);
  });
}

test('asks for consent, hears the user, replies aloud and listens again', async ({ page }) => {
  await fakeSpeech(page);
  await page.goto('/');
  const status = page.getByRole('status');
  const question = page.getByRole('region', { name: 'Question' });

  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await expect(question).toContainText('may send what you say');
  await question.getByRole('button', { name: 'Yes' }).click();
  await expect(question).toContainText('needs your microphone');
  await question.getByRole('button', { name: 'Yes' }).click();
  await expect(status).toContainText('listening');

  await page.evaluate('hear("hello")');
  await expect(status).toContainText('speaking');
  await expect(page.getByText('You said: hello')).toBeVisible();
  await page.evaluate('finishSpeaking()');
  await expect(status).toContainText('listening');

  // The answers are remembered.
  await page.reload();
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await expect(status).toContainText('listening');
});

test('explains why voice is unavailable after the user says no', async ({ page }) => {
  await fakeSpeech(page);
  await page.goto('/');
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await page.getByRole('button', { name: 'No', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('No recognition backend can be used');
  await expect(page.getByText('unavailable (declined)')).toBeVisible();
});

test('reports a security policy that blocks the speech worker, instead of hanging', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.assign(window, { SpeechRecognition: undefined, webkitSpeechRecognition: undefined });
  });
  await page.route('/', async (route) => {
    const response = await route.fetch();
    const policy = "script-src 'self' 'unsafe-inline' 'unsafe-eval'";
    await route.fulfill({
      response,
      headers: { ...response.headers(), 'content-security-policy': policy },
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Talk', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('No recognition backend can be used');
  await expect(page.getByText(/Whisper base \(WASM\):\s+unavailable \(failed\)/)).toBeVisible();
});
