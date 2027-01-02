import { afterEach, expect, test, vi } from 'vitest';

import {
  browserDefaultRecognition,
  browserLocalVoices,
  browserOnDeviceRecognition,
  browserRemoteVoices,
} from '../src/browser/index.js';
import type { DeviceInfo, ListenRequest } from '../src/index.js';

afterEach(() => vi.unstubAllGlobals());

const device: DeviceInfo = {
  webgpu: null,
  wasm: true,
  wasmThreads: { count: 1, reason: 'not-supported' },
};
const context = { language: 'en', device };
const loadContext = () => ({
  ...context,
  signal: new AbortController().signal,
  onProgress: vi.fn(),
});

class FakeRecognition {
  static last: FakeRecognition;
  static status = 'available';
  static install = vi.fn(async () => true);
  static available = async () => FakeRecognition.status;
  lang = '';
  continuous = false;
  processLocally?: boolean;
  onresult: (event: { results: { transcript: string }[][] }) => void = () => undefined;
  onerror: (event: { error: string }) => void = () => undefined;
  onend: () => void = () => undefined;
  constructor() {
    FakeRecognition.last = this;
  }
  start = vi.fn();
  stop = () => this.onend();
  abort = vi.fn();
}

async function listen(change: Partial<ListenRequest> = {}) {
  vi.stubGlobal('navigator', { languages: ['fr-FR', 'en-GB'] });
  vi.stubGlobal('webkitSpeechRecognition', FakeRecognition);
  const session = await browserDefaultRecognition().load(loadContext());
  const recognition = session.listen({
    language: 'en',
    options: {},
    untilStopped: false,
    signal: new AbortController().signal,
    onPartial: () => undefined,
    onAudioEnd: () => undefined,
    ...change,
  });
  recognition.result.catch(() => undefined);
  return { recognition, engine: FakeRecognition.last };
}

test('default recognition returns what it heard, in the user’s region', async () => {
  const onPartial = vi.fn();
  const { recognition, engine } = await listen({ onPartial, untilStopped: true });
  expect(engine).toMatchObject({ lang: 'en-GB', continuous: true });
  engine.onresult({ results: [[{ transcript: 'hello' }], [{ transcript: ' world' }]] });
  expect(onPartial).toHaveBeenCalledWith('hello world');
  recognition.stop();
  expect(await recognition.result).toBe('hello world');
});

test('maps recognition errors, and treats silence as empty', async () => {
  const quiet = await listen();
  quiet.engine.onerror({ error: 'no-speech' });
  quiet.engine.onend();
  expect(await quiet.recognition.result).toBe('');
  for (const [error, code] of [
    ['not-allowed', 'microphone-denied'],
    ['audio-capture', 'no-microphone'],
    ['network', 'backend-failed'],
  ] as const) {
    const { recognition, engine } = await listen();
    engine.onerror({ error });
    await expect(recognition.result).rejects.toMatchObject({ code });
  }
});

test('aborting stops the browser and rejects', async () => {
  const controller = new AbortController();
  const { recognition, engine } = await listen({ signal: controller.signal });
  controller.abort();
  expect(engine.abort).toHaveBeenCalled();
  await expect(recognition.result).rejects.toMatchObject({ code: 'cancelled' });
});

test('on-device recognition needs the browser’s promise, and may need a language pack', async () => {
  vi.stubGlobal('navigator', { languages: [] });
  const backend = browserOnDeviceRecognition();
  expect(await backend.check(context)).toMatchObject({ status: 'unavailable' });
  vi.stubGlobal('SpeechRecognition', FakeRecognition);
  FakeRecognition.status = 'downloadable';
  expect(await backend.check(context)).toEqual({ status: 'available', needsDownload: true });
  const session = await backend.load(loadContext());
  expect(FakeRecognition.install).toHaveBeenCalledWith({ langs: ['en-US'], processLocally: true });
  session.listen({
    language: 'en',
    options: {},
    untilStopped: false,
    signal: new AbortController().signal,
    onPartial: () => undefined,
    onAudioEnd: () => undefined,
  });
  expect(FakeRecognition.last.processLocally).toBe(true);
});

test('separates local voices from online ones, and speaks only with its own', async () => {
  const voice = (voiceURI: string, lang: string, localService: boolean) => ({
    voiceURI,
    name: voiceURI,
    lang,
    localService,
    default: false,
  });
  const voices = [
    voice('cloud', 'en-US', false),
    voice('local', 'en_US', true),
    voice('german', 'de-DE', true),
  ];
  const speak = vi.fn((utterance: { onstart: () => void; onend: () => void }) => {
    utterance.onstart();
    utterance.onend();
  });
  vi.stubGlobal('navigator', { languages: [] });
  vi.stubGlobal('SpeechSynthesisUtterance', class {});
  vi.stubGlobal('speechSynthesis', { getVoices: () => voices, speak, cancel: vi.fn() });

  const local = await browserLocalVoices().check(context);
  expect(local).toMatchObject({
    options: [{ id: 'voice', choices: [{ value: 'local' }] }, {}, {}, {}],
  });
  expect(await browserRemoteVoices().check(context)).toMatchObject({
    options: [{ choices: [{ value: 'cloud' }] }, {}, {}, {}],
  });

  const session = await browserLocalVoices().load(loadContext());
  const { signal } = new AbortController();
  const onStart = vi.fn();
  await session.speak('hi', { language: 'en', options: { voice: 'cloud' }, signal, onStart });
  expect(onStart).toHaveBeenCalledOnce();
  expect(speak.mock.calls[0]?.[0]).toMatchObject({ voice: voices[1] });
});
