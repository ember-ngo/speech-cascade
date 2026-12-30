import type {
  DataLocation,
  RecognitionBackend,
  RecognitionSession,
  SettingsStorage,
  SynthesisBackend,
  SynthesisSession,
  Verdict,
} from '../src/index.js';

interface Common {
  dataLocation?: DataLocation;
  verdict?: Verdict;
  onLoad?: () => void | Promise<void>;
}

export interface FakeRecognition extends RecognitionBackend {
  /** Ends the utterance in progress. */
  hear(text: string): void;
  fail(error: Error): void;
  listens: number;
}

export function fakeRecognition(id: string, config: Common = {}): FakeRecognition {
  let resolve: (text: string) => void = () => undefined;
  let reject: (error: Error) => void = () => undefined;
  const session: RecognitionSession = {
    listen() {
      fake.listens++;
      return {
        result: new Promise((res, rej) => {
          resolve = res;
          reject = rej;
        }),
        stop: () => resolve('stopped'),
      };
    },
    dispose: () => undefined,
  };
  const fake: FakeRecognition = {
    id,
    task: 'recognition',
    name: id,
    dataLocation: config.dataLocation ?? { kind: 'on-device' },
    options: [],
    listens: 0,
    check: async () => config.verdict ?? { status: 'available' },
    load: async () => {
      await config.onLoad?.();
      return session;
    },
    hear: (text) => resolve(text),
    fail: (error) => reject(error),
  };
  return fake;
}

export interface FakeSynthesis extends SynthesisBackend {
  spoken: string[];
  /** Resolves the sentence being spoken, when `manual` is set. */
  finish(): void;
}

export function fakeSynthesis(
  id: string,
  config: Common & { manual?: boolean } = {},
): FakeSynthesis {
  let resolve: () => void = () => undefined;
  const session: SynthesisSession = {
    speak(text) {
      fake.spoken.push(text);
      return config.manual ? new Promise((res) => (resolve = res)) : Promise.resolve();
    },
    dispose: () => undefined,
  };
  const fake: FakeSynthesis = {
    id,
    task: 'synthesis',
    name: id,
    dataLocation: config.dataLocation ?? { kind: 'on-device' },
    options: [],
    spoken: [],
    check: async () => config.verdict ?? { status: 'available' },
    load: async () => {
      await config.onLoad?.();
      return session;
    },
    finish: () => resolve(),
  };
  return fake;
}

export function memoryStorage(initial: Record<string, string> = {}): SettingsStorage {
  const items = new Map(Object.entries(initial));
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  };
}
