import { createHash } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { SpeechDetector } from '../src/audio/speech-detector.js';
import { parseCatalog, type CatalogFile, type DeviceInfo } from '../src/index.js';
import { engineFiles } from '../src/whisper/engine-files.js';
import { areCached, getFiles } from '../src/whisper/files.js';
import { cleanTranscript, defaultCatalog, whisperBackends } from '../src/whisper/index.js';

const device: DeviceInfo = {
  webgpu: null,
  wasm: true,
  wasmThreads: { count: 1, reason: 'not-supported' },
};

let stored: Map<string, Response>;
beforeEach(() => {
  stored = new Map();
  vi.stubGlobal('caches', {
    open: async () => ({
      match: async (key: string) => stored.get(key)?.clone(),
      put: async (key: string, response: Response) => void stored.set(key, response),
    }),
  });
});
afterEach(() => vi.unstubAllGlobals());

const fileOf = (text: string): CatalogFile => ({
  url: 'https://example.com/model.onnx',
  bytes: text.length,
  sha256: createHash('sha256').update(text).digest('hex'),
});

test('the default catalog is valid, and the engine matches the installed version', () => {
  expect(parseCatalog(defaultCatalog)).toEqual(defaultCatalog);
  const transformers = realpathSync('node_modules/@huggingface/transformers');
  const dist = join(transformers, '../../onnxruntime-web/dist');
  const { version } = JSON.parse(readFileSync(join(dist, '../package.json'), 'utf8')) as {
    version: string;
  };
  for (const file of Object.values(engineFiles).flatMap(({ mjs, wasm }) => [mjs, wasm])) {
    expect(file.url).toContain(`onnxruntime-web@${version}/`);
    const content = readFileSync(join(dist, file.url.split('/').at(-1)!));
    expect(file.bytes).toBe(content.length);
    expect(file.sha256).toBe(createHash('sha256').update(content).digest('hex'));
  }
});

test('downloads once, then reads from the cache', async () => {
  const file = fileOf('weights');
  const fetch = vi.fn(async () => new Response('weights'));
  vi.stubGlobal('fetch', fetch);
  const onProgress = vi.fn();
  expect(await areCached([file])).toBe(false);
  await getFiles([file], onProgress);
  expect(onProgress).toHaveBeenLastCalledWith(1);
  expect(await areCached([file])).toBe(true);
  const again = await getFiles([file], onProgress);
  expect(new TextDecoder().decode(again.get(file))).toBe('weights');
  expect(fetch).toHaveBeenCalledOnce();
});

test.each(['WEIGHTS', 'weights and more', 'wei'])(
  'refuses and does not store a changed file (%s)',
  async (served) => {
    const file = fileOf('weights');
    vi.stubGlobal('fetch', async () => new Response(served));
    await expect(getFiles([file], () => undefined)).rejects.toThrow('does not match the hash');
    expect(await areCached([file])).toBe(false);
  },
);

test('checks the device and language, and counts the engine in the download', async () => {
  const [webgpu, wasm] = whisperBackends();
  expect(await webgpu!.check({ language: 'en', device })).toMatchObject({
    reason: { code: 'not-supported', feature: 'webgpu' },
  });
  expect(await wasm!.check({ language: 'fr', device })).toMatchObject({
    reason: { code: 'language-not-supported' },
  });
  const verdict = await wasm!.check({ language: 'en-GB', device });
  expect(verdict).toMatchObject({ status: 'available', needsDownload: true });
  expect(verdict.estimate!.downloadMB).toBeGreaterThan(85);
});

test('removes notes about sounds from a transcript', () => {
  expect(cleanTranscript(' [BLANK_AUDIO]')).toBe('');
  expect(cleanTranscript(' Hello (door closes)  there.')).toBe('Hello there.');
});

function hear(...parts: [level: number, ms: number][]): SpeechDetector {
  const detector = new SpeechDetector();
  for (const [level, ms] of parts) {
    for (let time = 0; time < ms; time += 20) {
      detector.push(new Float32Array(320).fill(level), 16_000);
    }
  }
  return detector;
}

test('finds speech, waits through short pauses and ends after a long one', () => {
  expect(hear([0.001, 1000], [0.1, 500], [0.001, 500])).toMatchObject({
    startedAt: 1000,
    ended: false,
  });
  expect(hear([0.001, 1000], [0.1, 500], [0.001, 500], [0.1, 200])).toMatchObject({ ended: false });
  expect(hear([0.001, 1000], [0.1, 500], [0.001, 1000])).toMatchObject({ ended: true });
});

test('ignores clicks and steady background noise', () => {
  expect(hear([0.001, 500], [0.5, 40], [0.001, 2000]).startedAt).toBeUndefined();
  expect(hear([0.005, 5000]).startedAt).toBeUndefined();
});
