import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { VoiceError, createVoice, type Question, type Voice } from '../src/index.js';
import { fakeRecognition, fakeSynthesis, memoryStorage } from './fakes.js';

let permission = 'granted';
beforeEach(() => {
  permission = 'granted';
  vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: permission }) } });
});
afterEach(() => vi.unstubAllGlobals());

const online = { kind: 'browser-vendor' } as const;
const question = (voice: Voice, kind: Question['kind']) =>
  vi.waitFor(() => {
    expect(voice.snapshot.question?.kind).toBe(kind);
    return voice.snapshot.question!;
  });
const state = (voice: Voice, expected: string) =>
  vi.waitFor(() => expect(voice.snapshot.state).toBe(expected));

test('hears an utterance and speaks a reply', async () => {
  const mic = fakeRecognition('mic');
  const speaker = fakeSynthesis('speaker', { manual: true });
  const voice = createVoice({ recognition: [mic], synthesis: [speaker], storage: null });
  expect(voice.snapshot.state).toBe('idle');

  const listening = voice.listen();
  await state(voice, 'listening');
  mic.hear(' hello ');
  expect(await listening.result).toBe('hello');
  expect(voice.snapshot.state).toBe('ready');

  const speaking = voice.speak('One. Two.');
  await state(voice, 'speaking');
  expect(speaker.spoken).toEqual(['One.']);
  speaker.finish();
  await vi.waitFor(() => expect(speaker.spoken).toEqual(['One.', 'Two.']));
  speaker.finish();
  await speaking;
  expect(voice.snapshot.state).toBe('ready');
});

test('asks once before sending the voice off the device, and remembers the answer', async () => {
  const storage = memoryStorage();
  const load = vi.fn();
  const config = () => ({
    recognition: [fakeRecognition('online', { dataLocation: online, onLoad: load })],
    storage,
  });
  const voice = createVoice(config());
  const ready = voice.prepare();
  const asked = await question(voice, 'off-device');
  expect(load).not.toHaveBeenCalled();
  asked.answer(true);
  await ready;
  expect(load).toHaveBeenCalledOnce();

  const later = createVoice(config());
  await later.prepare();
  expect(later.snapshot.active.recognition).toBe('online');
});

test('uses the next backend when the user says no', async () => {
  const voice = createVoice({
    recognition: [fakeRecognition('online', { dataLocation: online }), fakeRecognition('local')],
    storage: null,
  });
  const ready = voice.prepare();
  (await question(voice, 'off-device')).answer(false);
  await ready;
  expect(voice.snapshot.active.recognition).toBe('local');
  expect(voice.snapshot.recognition[0]?.verdict).toMatchObject({ reason: { code: 'declined' } });
});

test('the developer can turn the off-device question off', async () => {
  const voice = createVoice({
    recognition: [fakeRecognition('online', { dataLocation: online })],
    askBeforeOffDevice: false,
    storage: null,
  });
  await voice.prepare();
  expect(voice.snapshot.active.recognition).toBe('online');
});

test('asks only before downloads that are large or of unknown size', async () => {
  const sized = (downloadMB: number) => ({
    status: 'available' as const,
    needsDownload: true,
    estimate: {
      downloadMB,
      memoryMB: 1,
      memoryPool: 'gpu' as const,
      realTimeFactor: 0.1,
      source: 'estimated' as const,
    },
  });
  const make = (verdict: Parameters<typeof fakeRecognition>[1]) =>
    createVoice({ recognition: [fakeRecognition('model', verdict)], storage: null });

  await make({ verdict: sized(99) }).prepare();

  const large = make({ verdict: sized(101) });
  const ready = large.prepare();
  expect(await question(large, 'download')).toMatchObject({ downloadMB: 101 });
  large.snapshot.question?.answer(true);
  await ready;

  const unknown = make({ verdict: { status: 'available', needsDownload: true } });
  const cancelled = unknown.prepare();
  expect(await question(unknown, 'download')).not.toHaveProperty('downloadMB');
  unknown.stop();
  await expect(cancelled).rejects.toMatchObject({ code: 'cancelled' });
  expect(unknown.snapshot).toMatchObject({ question: null, error: null });
});

test('moves on when a backend fails to load or breaks while listening', async () => {
  const first = fakeRecognition('first', { onLoad: () => Promise.reject(new Error('no memory')) });
  const second = fakeRecognition('second');
  const third = fakeRecognition('third');
  const voice = createVoice({ recognition: [first, second, third], storage: null });
  const listening = voice.listen();
  await vi.waitFor(() => expect(second.listens).toBe(1));
  second.fail(new VoiceError('backend-failed', 'network'));
  await vi.waitFor(() => expect(third.listens).toBe(1));
  third.hear('hi');
  expect(await listening.result).toBe('hi');
  expect(voice.snapshot.recognition.map((item) => item.verdict)).toMatchObject([
    { reason: { code: 'failed', message: 'no memory' } },
    { reason: { code: 'failed', message: 'network' } },
    { status: 'available' },
  ]);
});

test('reports that voice is unavailable when nothing passes', async () => {
  const verdict = {
    status: 'unavailable',
    reason: { code: 'not-supported', feature: 'speech-recognition' },
  } as const;
  const voice = createVoice({ recognition: [fakeRecognition('a', { verdict })], storage: null });
  await expect(voice.listen().result).rejects.toMatchObject({ code: 'unavailable' });
  expect(voice.snapshot).toMatchObject({ state: 'error', error: { code: 'unavailable' } });
});

test('explains the microphone before the browser prompts, and stops if it is blocked', async () => {
  permission = 'prompt';
  const mic = fakeRecognition('mic');
  const voice = createVoice({ recognition: [mic], storage: null });
  const listening = voice.listen();
  const asked = await question(voice, 'microphone');
  expect(mic.listens).toBe(0);
  asked.answer(true);
  await state(voice, 'listening');
  listening.cancel();
  await expect(listening.result).rejects.toMatchObject({ code: 'cancelled' });

  permission = 'denied';
  await expect(voice.listen().result).rejects.toMatchObject({ code: 'microphone-denied' });
  // A blocked microphone is not the backend's fault, so it stays the active one.
  expect(voice.snapshot.active.recognition).toBe('mic');
});

test('releasing push to talk before listening begins hears nothing', async () => {
  const mic = fakeRecognition('mic');
  const listening = createVoice({ recognition: [mic], storage: null }).listen({
    untilStopped: true,
  });
  listening.stop();
  expect(await listening.result).toBe('');
  expect(mic.listens).toBe(0);
});

test('speaking and listening replace each other', async () => {
  const mic = fakeRecognition('mic');
  const speaker = fakeSynthesis('speaker', { manual: true });
  const voice = createVoice({ recognition: [mic], synthesis: [speaker], storage: null });
  const speaking = voice.speak('A long story.');
  await state(voice, 'speaking');
  voice.listen();
  await expect(speaking).rejects.toMatchObject({ code: 'cancelled' });
  await state(voice, 'listening');
});

test('a saved order wins, damaged settings are ignored, and locked ones stay fixed', async () => {
  const backends = () => [fakeRecognition('a'), fakeRecognition('b')];
  const saved = JSON.stringify({ order: { recognition: ['b'] }, maxDownloadMB: 'lots' });
  const storage = memoryStorage({ 'speech-cascade': saved });

  const voice = createVoice({ recognition: backends(), storage });
  await voice.prepare();
  expect(voice.snapshot.active.recognition).toBe('b');
  expect(voice.snapshot.settings).not.toHaveProperty('maxDownloadMB');

  const locked = createVoice({ recognition: backends(), storage, locked: ['order'] });
  await locked.prepare();
  expect(locked.snapshot.active.recognition).toBe('a');
  expect(() => locked.updateSettings({ order: {} })).toThrow('locked');
});

test('changing the order chooses again, and undefined clears a setting', async () => {
  const voice = createVoice({
    recognition: [fakeRecognition('a'), fakeRecognition('b')],
    storage: null,
  });
  await voice.prepare();
  voice.updateSettings({ order: { recognition: ['b', 'a'] }, gpuMemoryMB: 4096 });
  expect(voice.snapshot.active).toEqual({});
  await voice.prepare();
  expect(voice.snapshot.active.recognition).toBe('b');
  voice.updateSettings({ gpuMemoryMB: undefined });
  expect(voice.snapshot.settings).not.toHaveProperty('gpuMemoryMB');
});

test('one-time setup waits for the user, who can change settings meanwhile', async () => {
  const voice = createVoice({
    recognition: [fakeRecognition('a'), fakeRecognition('b')],
    setup: 'ask-once',
    storage: null,
  });
  const ready = voice.prepare();
  await vi.waitFor(() => expect(voice.snapshot.settingsOpen).toBe(true));
  voice.updateSettings({ order: { recognition: ['b'] } });
  expect(voice.snapshot.active).toEqual({});
  voice.completeSetup();
  await ready;
  expect(voice.snapshot).toMatchObject({ settingsOpen: false, active: { recognition: 'b' } });

  const closed = createVoice({
    recognition: [fakeRecognition('a')],
    setup: 'ask-once',
    storage: null,
  });
  const waiting = closed.prepare();
  await vi.waitFor(() => expect(closed.snapshot.settingsOpen).toBe(true));
  closed.closeSettings();
  await expect(waiting).rejects.toMatchObject({ code: 'cancelled' });
});

test('rejects a configuration that cannot work', () => {
  const twice = [fakeRecognition('a'), fakeRecognition('a')];
  expect(() => createVoice({ recognition: twice })).toThrow('have the id "a"');
  expect(() =>
    createVoice({ listening: { allowed: ['push-to-talk'], default: 'pause-while-speaking' } }),
  ).toThrow('allowed mode');
});

test('a backend used despite its estimate asks about the download only when one is needed', async () => {
  const slow = (needsDownload: boolean) => {
    const estimate = {
      downloadMB: 500,
      memoryMB: 1,
      memoryPool: 'system' as const,
      realTimeFactor: 2,
      source: 'estimated' as const,
    };
    const verdict = { status: 'available' as const, needsDownload, estimate };
    const saved = JSON.stringify({ overrides: ['slow'] });
    return createVoice({
      recognition: [fakeRecognition('slow', { verdict })],
      storage: memoryStorage({ 'speech-cascade': saved }),
    });
  };
  await slow(false).prepare();
  const voice = slow(true);
  const ready = voice.prepare();
  (await question(voice, 'download')).answer(true);
  await ready;
});

test('prepares the next sentence while the current one plays', async () => {
  const speaker = fakeSynthesis('speaker', { manual: true });
  const session = await speaker.load({} as never);
  session.prepare = vi.fn();
  const voice = createVoice({ synthesis: [speaker], storage: null });
  const speaking = voice.speak('One. Two.');
  await vi.waitFor(() => expect(session.prepare).toHaveBeenCalledOnce());
  expect(speaker.spoken).toEqual(['One.']);
  speaker.finish();
  await vi.waitFor(() => expect(speaker.spoken).toHaveLength(2));
  speaker.finish();
  await speaking;
  expect(session.prepare).toHaveBeenCalledOnce();
});

test('tries a backend that is not the first choice, then goes back', async () => {
  const [a, b] = [fakeRecognition('a'), fakeRecognition('b')];
  const voice = createVoice({ recognition: [a, b], storage: null });
  await voice.prepare();
  const trial = voice.tryListening('b');
  await state(voice, 'listening');
  expect(voice.snapshot.active.recognition).toBe('b');
  b.hear('test');
  expect(await trial.result).toBe('test');
  expect(voice.snapshot.active.recognition).toBeUndefined();
  await voice.prepare();
  expect(voice.snapshot.active.recognition).toBe('a');
});

test('a failed trial does not fall back', async () => {
  const broken = fakeSynthesis('broken', { onLoad: () => Promise.reject(new Error('boom')) });
  const other = fakeSynthesis('other');
  const voice = createVoice({ synthesis: [broken, other], storage: null });
  await expect(voice.trySpeaking('broken', 'Hi.').result).rejects.toMatchObject({
    code: 'backend-failed',
  });
  expect(other.spoken).toEqual([]);
  await vi.waitFor(() =>
    expect(voice.snapshot.synthesis[0]?.verdict).toMatchObject({ reason: { message: 'boom' } }),
  );
  broken.load = other.load;
  await voice.trySpeaking('broken', 'Hi.').result;
  expect(other.spoken).toEqual(['Hi.']);
});

test('cancelling a trial stops its download', async () => {
  const signals: AbortSignal[] = [];
  const slow = fakeSynthesis('slow');
  slow.load = ({ signal }) => {
    signals.push(signal);
    return new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error())));
  };
  const voice = createVoice({ synthesis: [slow], storage: null });
  const trial = voice.trySpeaking('slow', 'Hi.');
  await vi.waitFor(() => expect(signals).toHaveLength(1));
  trial.cancel();
  await expect(trial.result).rejects.toMatchObject({ code: 'cancelled' });
  expect(signals[0]!.aborted).toBe(true);
  expect(voice.snapshot.error).toBeNull();
});

test('backends can be tried during the one-time setup, without losing what waits for it', async () => {
  const [a, b] = [fakeRecognition('a'), fakeRecognition('b')];
  const voice = createVoice({ recognition: [a, b], setup: 'ask-once', storage: null });
  const waiting = voice.listen();
  await vi.waitFor(() => expect(voice.snapshot.settingsOpen).toBe(true));

  const first = voice.tryListening('b');
  await vi.waitFor(() => expect(b.listens).toBe(1));
  b.hear('trial');
  expect(await first.result).toBe('trial');

  // Finishing the setup in the middle of a trial ends the trial.
  const second = voice.tryListening('b');
  await vi.waitFor(() => expect(b.listens).toBe(2));
  voice.completeSetup();
  await expect(second.result).rejects.toMatchObject({ code: 'cancelled' });
  await vi.waitFor(() => expect(a.listens).toBe(1));
  a.hear('real');
  expect(await waiting.result).toBe('real');
});

test('reorders the list at once', async () => {
  const voice = createVoice({
    recognition: [fakeRecognition('a'), fakeRecognition('b')],
    storage: null,
  });
  await voice.check();
  voice.updateSettings({ order: { recognition: ['b', 'a'] } });
  expect(voice.snapshot.recognition.map((item) => item.backend.id)).toEqual(['b', 'a']);
});

test('onStart fires once for the whole text, also when another backend takes over', async () => {
  const broken = fakeSynthesis('broken', { manual: true });
  const other = fakeSynthesis('other');
  const first = await broken.load({} as never);
  const second = await other.load({} as never);
  const onStart = vi.fn();
  first.speak = async (_, request) => {
    request.onStart!();
    throw new Error('boom');
  };
  second.speak = async (_, request) => request.onStart!();
  const voice = createVoice({ synthesis: [broken, other], storage: null });
  await voice.speak('One. Two.', { onStart });
  expect(voice.snapshot.active.synthesis).toBe('other');
  expect(onStart).toHaveBeenCalledOnce();
});

test('onStart does not fire when speech is cancelled first', async () => {
  const speaker = fakeSynthesis('speaker');
  const session = await speaker.load({} as never);
  let start: () => void = () => undefined;
  session.speak = (_, request) => {
    start = request.onStart!;
    return new Promise(() => undefined);
  };
  const voice = createVoice({ synthesis: [speaker], storage: null });
  const onStart = vi.fn();
  const speaking = voice.speak('Hi.', { onStart });
  await state(voice, 'speaking');
  voice.stop();
  await expect(speaking).rejects.toMatchObject({ code: 'cancelled' });
  start();
  expect(onStart).not.toHaveBeenCalled();
});

test('an error in onStart is the app’s, and does not break the backend', async () => {
  const report = vi.fn();
  vi.stubGlobal('reportError', report);
  const speaker = fakeSynthesis('speaker');
  const session = await speaker.load({} as never);
  session.speak = async (_, request) => request.onStart!();
  const voice = createVoice({ synthesis: [speaker], storage: null });
  const error = new Error('app');
  await voice.speak('Hi.', {
    onStart: () => {
      throw error;
    },
  });
  expect(report).toHaveBeenCalledWith(error);
});

test('prepareSpeech does nothing until a backend is loaded, and never disturbs speech', async () => {
  const onLoad = vi.fn();
  const speaker = fakeSynthesis('speaker', { manual: true, onLoad });
  const voice = createVoice({ synthesis: [speaker], storage: null });
  voice.prepareSpeech('Not yet.');
  await Promise.resolve();
  expect(onLoad).not.toHaveBeenCalled();
  expect(voice.snapshot).toMatchObject({ state: 'idle', synthesis: [] });

  const session = await speaker.load({} as never);
  session.prepare = vi.fn();
  const speaking = voice.speak('Current.');
  await state(voice, 'speaking');
  const pronunciations = { one: 'wˈʌn' };
  voice.prepareSpeech('One. Two. Three.', { pronunciations });
  await vi.waitFor(() => expect(session.prepare).toHaveBeenCalledTimes(2));
  expect(session.prepare).toHaveBeenCalledWith(
    'One.',
    expect.objectContaining({ pronunciations }),
    'later',
  );
  expect(voice.snapshot.state).toBe('speaking');
  speaker.finish();
  await speaking;
  expect(speaker.spoken).toEqual(['Current.']);
});

test('tells each backend what the user chose for its options', async () => {
  const speaker = fakeSynthesis('speaker');
  const check = vi.spyOn(speaker, 'check');
  const load = vi.spyOn(speaker, 'load');
  const options = { speaker: { voice: 'emma' } };
  const storage = memoryStorage({ 'speech-cascade': JSON.stringify({ options }) });
  await createVoice({ synthesis: [speaker], storage }).prepare();
  expect(check.mock.calls[0]![0].options).toEqual({ voice: 'emma' });
  expect(load.mock.calls[0]![0].options).toEqual({ voice: 'emma' });
});
