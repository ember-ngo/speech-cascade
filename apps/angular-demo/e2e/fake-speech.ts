import type { Page } from '@playwright/test';

/** Test browsers have no speech engine, so this replaces the engine and keeps the rest real. */
export async function fakeSpeech(page: Page): Promise<void> {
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
