import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { DeviceInfo } from '../src/index.js';
import { defaultCatalog, kokoroBackends, kokoroWebGpu } from '../src/kokoro/index.js';
import { cut, normalize, toPhonemes } from '../src/kokoro/phonemes.js';

beforeEach(() => vi.stubGlobal('caches', undefined));
afterEach(() => vi.unstubAllGlobals());

test.each([
  ['Dr. Smith paid $5.50, etc.', 'Doctor Smith paid 5 dollars and 50 cents, etc'],
  ['It costs $1 or £2,000.', 'It costs 1 dollar or 2000 pounds.'],
  ['At 7:05 or 8:00 in 1984', "At 7 oh 5 or 8 o'clock in 19 84"],
  ['Version 3.14 of 10-20', 'Version 3 point 1 4 of 10 to 20'],
  ['The “big” (red) one', 'The "big" «red» one'],
])('writes out %s', (text, expected) => {
  expect(normalize(text)).toBe(expected);
});

test('keeps punctuation out of the phonemizer, and picks the accent', async () => {
  const phonemize = vi.fn(async (text: string) => [`<${text}>`]);
  expect(await toPhonemes('Well, hello there!', true, { phonemize })).toBe(
    '<Well>, <hello theɹe>!',
  );
  expect(phonemize).toHaveBeenCalledWith('Well', 'en');
  await toPhonemes('Hi', false, { phonemize });
  expect(phonemize).toHaveBeenLastCalledWith('Hi', 'en-us');
});

test('cuts long phonemes at spaces without losing any', () => {
  const words = Array.from({ length: 300 }, (_, i) => `w${i}`).join(' ');
  const parts = cut(words, 100);
  expect(parts.every((part) => part.length <= 100)).toBe(true);
  expect(parts.join(' ')).toBe(words);
  expect(cut('x'.repeat(250), 100).map((part) => part.length)).toEqual([100, 100, 50]);
});

test('does not load the phonemizer until the backend is loaded', async () => {
  const phonemizer = vi.fn(() => Promise.reject(new Error('phonemizer is not installed')));
  const [backend] = kokoroBackends({ phonemizer });
  const device: DeviceInfo = {
    webgpu: null,
    wasm: true,
    wasmThreads: { count: 1, reason: 'page-not-isolated' },
  };
  const verdict = await backend!.check({ language: 'en', device });
  expect(verdict.estimate!.realTimeFactor).toBeGreaterThan(1);
  expect(phonemizer).not.toHaveBeenCalled();
  const context = { signal: new AbortController().signal, onProgress: () => undefined };
  await expect(backend!.load({ language: 'en', device, ...context })).rejects.toThrow(
    'phonemizer is not installed',
  );
});

test('refuses a synthesis model without voices', () => {
  const models = defaultCatalog.models.map((model) => ({ ...model, voices: [] }));
  const phonemizer = () => Promise.reject(new Error('not used'));
  expect(() => kokoroBackends({ phonemizer, catalog: { version: 1, models } })).toThrow(
    'no voices',
  );
});

test('offers the WebGPU model only to apps that add it', async () => {
  expect(kokoroBackends().map(({ id }) => id)).toEqual(['kokoro-wasm']);
  const models = [kokoroWebGpu, ...defaultCatalog.models];
  const [gpu, wasm] = kokoroBackends({ catalog: { ...defaultCatalog, models } });
  expect([gpu!.id, wasm!.id]).toEqual(['kokoro-webgpu', 'kokoro-wasm']);
  const device: DeviceInfo = {
    webgpu: { maxBufferMB: 2048, shaderF16: false },
    wasm: true,
    wasmThreads: { count: 1, reason: 'page-not-isolated' },
  };
  const verdict = await gpu!.check({ language: 'en', device });
  expect(verdict).toMatchObject({ status: 'available', needsDownload: true });
  expect(verdict.estimate).toMatchObject({ memoryPool: 'gpu' });
  expect(verdict.estimate!.downloadMB).toBeGreaterThan(300);
});
