import { createHash } from 'node:crypto';

import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import type { Catalog, CatalogFile, DeviceInfo, SpeakRequest } from '../src/index.js';
import { defaultCatalog, kokoroBackends, type KokoroConfig } from '../src/kokoro/index.js';

interface Job {
  phonemes: string;
  voice: string;
  finish(): void;
  fail(): void;
}
let jobs: Job[] = [];
const made = () => jobs.map((job) => job.phonemes);

vi.mock('../src/engine/model-backend.js', async (original) => ({
  ...(await original<object>()),
  loadModel: async () => ({
    synthesize: ({ phonemes, voice }: { phonemes: string; voice: string }) =>
      new Promise((resolve, reject) =>
        jobs.push({
          phonemes,
          voice,
          finish: () => resolve(new Float32Array(1)),
          fail: () => reject(new Error('broken')),
        }),
      ),
    dispose: () => undefined,
  }),
}));

/** Every sound plays until `end()`. */
let sources: { onended?: () => void; stop: () => void }[] = [];
const end = () => sources.at(-1)!.onended!();

class FakeAudioContext {
  state = 'running';
  destination = {};
  createBuffer = () => ({ copyToChannel: () => undefined });
  createGain = () => ({ gain: {}, connect: () => undefined, disconnect: () => undefined });
  createBufferSource = () => ({
    connect: (node: object) => node,
    start() {
      sources.push(this as never);
    },
    stop: () => undefined,
  });
  close = async () => undefined;
}

const contents = {
  'us.json': { one: 'us1', two: 'us2', three: 'us3', four: 'us4', five: 'us5', line: 'usl' },
  'gb.json': { one: 'gb1' },
};
const file = (name: keyof typeof contents): CatalogFile => {
  const text = JSON.stringify(contents[name]);
  const sha256 = createHash('sha256').update(text).digest('hex');
  return { url: `https://example.com/${name}`, bytes: Buffer.byteLength(text), sha256 };
};
const catalog: Catalog = {
  ...defaultCatalog,
  models: defaultCatalog.models.filter(({ id }) => id === 'kokoro-wasm'),
  dictionaries: { 'en-US': [file('us.json')], 'en-GB': [file('gb.json')] },
};
const device: DeviceInfo = {
  webgpu: null,
  wasm: true,
  wasmThreads: { count: 1, reason: 'page-not-isolated' },
};
const fetched = vi.fn();

beforeEach(() => {
  jobs = [];
  sources = [];
  fetched.mockClear();
  vi.stubGlobal('caches', undefined);
  vi.stubGlobal('AudioContext', FakeAudioContext);
  vi.stubGlobal('fetch', async (url: string) => {
    const name = url.split('/').at(-1) as keyof typeof contents;
    fetched(name);
    return new Response(JSON.stringify(contents[name]));
  });
});
afterEach(() => vi.unstubAllGlobals());

const load = (config: KokoroConfig = {}, options = {}) =>
  kokoroBackends({ catalog, ...config })[0]!.load({
    language: 'en',
    device,
    options,
    signal: new AbortController().signal,
    onProgress: () => undefined,
  });
const request = (extra: Partial<SpeakRequest> = {}): SpeakRequest => ({
  language: 'en',
  options: {},
  signal: new AbortController().signal,
  ...extra,
});
const until = (count: number) => vi.waitFor(() => expect(jobs).toHaveLength(count));
const playing = (count: number) => vi.waitFor(() => expect(sources).toHaveLength(count));
/** Lets everything that is not waiting for the engine settle. */
const settle = () => new Promise((done) => setTimeout(done, 5));

test('the estimate includes the dictionaries of the chosen voice, unless the app reads itself', async () => {
  const size = async (config: KokoroConfig, options = {}) => {
    const verdict = await kokoroBackends(config)[0]!.check({ language: 'en', device, options });
    return verdict.estimate!.downloadMB * 1024 * 1024;
  };
  const wasm = { ...defaultCatalog, models: catalog.models };
  const without = await size({ catalog: wasm, phonemizer: () => Promise.reject(new Error()) });
  expect((await size({ catalog: wasm })) - without).toBeCloseTo(3000469 + 3099517, 0);
  expect((await size({ catalog: wasm }, { voice: 'bf_emma' })) - without).toBeCloseTo(
    2838552 + 3663898,
    0,
  );
});

test('loads the accent of the chosen voice, and the other one when a voice needs it', async () => {
  const session = await load();
  expect(fetched.mock.calls).toEqual([['us.json']]);
  const british = request({ options: { voice: 'bf_emma' } });
  // Making something ready must not download.
  session.prepare!('one', british, 'later');
  await settle();
  expect(fetched).toHaveBeenCalledOnce();
  session.speak('one', british).catch(() => undefined);
  await until(1);
  expect(made()).toEqual(['gb1']);
  expect(fetched.mock.calls).toEqual([['us.json'], ['gb.json']]);

  fetched.mockClear();
  await load({}, { voice: 'bf_emma' });
  expect(fetched.mock.calls).toEqual([['gb.json']]);
});

test('a dictionary that cannot be loaded fails the backend', async () => {
  vi.stubGlobal('fetch', async () => new Response(null, { status: 404 }));
  await expect(load()).rejects.toThrow('HTTP 404');
});

test('reports each unknown word once', async () => {
  const onUnknownWord = vi.fn();
  const session = await load({ onUnknownWord });
  session.prepare!('zorblat one', request());
  session.prepare!('Zorblat two', request());
  session.prepare!('zorblat three', request({ pronunciations: { zorblat: 'z' } }));
  await until(1);
  expect(onUnknownWord.mock.calls).toEqual([['zorblat']]);
});

test('onStart fires when the sound begins, and never after cancelling', async () => {
  const session = await load();
  const onStart = vi.fn();
  const spoken = session.speak('one', request({ onStart }));
  await until(1);
  await settle();
  expect(onStart).not.toHaveBeenCalled();
  jobs[0]!.finish();
  await playing(1);
  expect(onStart).toHaveBeenCalledOnce();
  end();
  await spoken;

  const controller = new AbortController();
  const cut = session.speak('two', request({ onStart, signal: controller.signal }));
  await until(2);
  controller.abort();
  jobs[1]!.finish();
  await expect(cut).rejects.toMatchObject({ code: 'cancelled' });
  expect(onStart).toHaveBeenCalledOnce();
});

test('makes a prepared text only once, and again after it was spoken', async () => {
  const session = await load();
  session.prepare!('line', request(), 'later');
  await until(1);
  for (const _ of [1, 2]) {
    const spoken = session.speak('line', request());
    await until(_);
    jobs.at(-1)!.finish();
    await playing(_);
    end();
    await spoken;
  }
  expect(made()).toEqual(['usl', 'usl']);
});

test('a prepared line survives while the current line is made', async () => {
  const session = await load();
  const speak = async (text: string, next?: string) => {
    const count = sources.length + 1;
    const spoken = session.speak(text, request());
    if (next) session.prepare!(next, request(), 'next');
    await vi.waitFor(async () => {
      jobs.forEach((job) => job.finish());
      await Promise.resolve();
      expect(sources).toHaveLength(count);
    });
    end();
    await spoken;
  };
  const first = session.speak('one', request());
  session.prepare!('line', request(), 'later');
  await vi.waitFor(() => {
    jobs.forEach((job) => job.finish());
    expect(sources).toHaveLength(1);
  });
  end();
  await first;
  await speak('two', 'three');
  await speak('three', 'four');
  await speak('four', 'five');
  await speak('five');
  await speak('line');
  expect(made().filter((phonemes) => phonemes === 'usl')).toHaveLength(1);
});

test('audio needed now goes ahead of prepared audio that has not started', async () => {
  const session = await load();
  session.prepare!('one', request(), 'later');
  session.prepare!('two', request(), 'later');
  await until(1);
  session.speak('three', request()).catch(() => undefined);
  session.prepare!('four', request(), 'next');
  await settle();
  // The engine cannot be interrupted, so what has started is finished first.
  expect(made()).toEqual(['us1']);
  for (const count of [2, 3, 4]) {
    jobs.at(-1)!.finish();
    await until(count);
  }
  expect(made()).toEqual(['us1', 'us3', 'us4', 'us2']);
});

test('different pronunciations do not share audio, and equal ones do', async () => {
  const session = await load();
  session.prepare!('line', request({ pronunciations: { line: 'A', x: 'y' } }));
  session.prepare!('line', request({ pronunciations: { x: 'y', line: 'A' } }));
  session.prepare!('line', request({ pronunciations: { Line: 'B' } }));
  session.prepare!('line', request());
  for (const count of [1, 2, 3]) {
    await until(count);
    jobs.at(-1)!.finish();
  }
  await settle();
  expect(made()).toEqual(['A', 'B', 'usl']);
});

test('cancelled speech leaves the queue, and a failure can be tried again', async () => {
  const session = await load();
  session.prepare!('one', request());
  await until(1);
  const controller = new AbortController();
  const cut = session.speak('two', request({ signal: controller.signal }));
  await settle();
  controller.abort();
  await expect(cut).rejects.toMatchObject({ code: 'cancelled' });
  jobs[0]!.fail();
  await settle();
  expect(made()).toEqual(['us1']);
  const spoken = session.speak('one', request());
  await until(2);
  jobs[1]!.fail();
  await expect(spoken).rejects.toThrow('broken');
});

test('a repeated sentence is not made twice', async () => {
  const session = await load();
  const first = session.speak('one', request());
  await until(1);
  session.prepare!('one', request(), 'next');
  jobs[0]!.finish();
  await playing(1);
  end();
  await first;
  const second = session.speak('one', request());
  await playing(2);
  end();
  await second;
  expect(jobs).toHaveLength(1);
});
