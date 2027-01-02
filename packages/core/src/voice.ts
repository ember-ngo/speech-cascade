import { detectDevice } from './device.js';
import { VoiceError, cancelled, isCancelled, messageOf } from './errors.js';
import {
  checkBackends,
  deduct,
  isOverridable,
  isUsable,
  memoryBudget,
  type Candidate,
  type Limits,
} from './selection.js';
import { sentences } from './sentences.js';
import {
  applyPatch,
  assertUnlocked,
  browserStorage,
  readSettings,
  writeSettings,
  type ListeningMode,
  type SettingName,
  type Settings,
  type SettingsPatch,
  type SettingsStorage,
} from './settings.js';
import type { VoiceState } from './states.js';
import { createStore, type Subscribable } from './store.js';
import type {
  Backend,
  DeviceInfo,
  OptionSpec,
  OptionValue,
  Progress,
  Recognition,
  RecognitionBackend,
  RecognitionSession,
  SpeakRequest,
  SpeechOptions,
  SpeechTask,
  SynthesisBackend,
  SynthesisSession,
} from './types.js';

export interface VoiceConfig {
  /** A BCP 47 tag. Defaults to `en`. */
  language?: string;
  /** Backends in order of priority. Leave a task out if the app does not need it. */
  recognition?: RecognitionBackend[];
  synthesis?: SynthesisBackend[];
  /** `ask-once` opens the settings before the first use and waits for `completeSetup()`. */
  setup?: 'automatic' | 'ask-once';
  /** Ask before using a backend that may send data off the device. Defaults to true. */
  askBeforeOffDevice?: boolean;
  limits?: Partial<Limits> & {
    /** Ask before a download larger than this, or of unknown size. Defaults to 100. */
    askAboveMB?: number;
  };
  /** GPU memory that the app itself needs. */
  reserve?: { gpuMemoryMB?: number };
  wasmThreads?: 'auto' | 'single';
  listening?: { allowed?: ListeningMode[]; default?: ListeningMode };
  /** Settings that the user cannot change. */
  locked?: SettingName[];
  /** Where to keep the user's choices. Defaults to `localStorage`; null keeps them in memory. */
  storage?: SettingsStorage | null;
  storageKey?: string;
}

/** Something the user has to agree to before the voice can go on. The app or panel shows it. */
export type Question = { answer(yes: boolean): void } & (
  | { kind: 'off-device'; backend: Backend }
  /** Without `downloadMB`, the size is unknown. */
  | { kind: 'download'; backend: Backend; downloadMB?: number }
  /** Shown before the browser's own microphone prompt, to explain why it appears. */
  | { kind: 'microphone' }
);

export interface VoiceSnapshot {
  state: VoiceState;
  /** Set while `downloading`. */
  progress: Progress | null;
  /** What has been heard so far in the current utterance. */
  partial: string;
  /** The last failure, until the next action. */
  error: VoiceError | null;
  question: Question | null;
  /** Every backend with its verdict, by priority. Empty until the first check. */
  recognition: Candidate<RecognitionBackend>[];
  synthesis: Candidate<SynthesisBackend>[];
  /** Ids of the loaded backends. */
  active: Partial<Record<SpeechTask, string>>;
  device: DeviceInfo | null;
  settings: Settings;
  settingsOpen: boolean;
  listeningMode: ListeningMode;
}

export interface Listening {
  /** What was heard, or an empty string for silence. */
  result: Promise<string>;
  /** Ends the utterance and keeps what was heard. */
  stop(): void;
  /** Discards the utterance. `result` rejects with the code `cancelled`. */
  cancel(): void;
}

export interface Speaking {
  /** Resolves when the text has been spoken. Rejects with the code `cancelled` after `cancel()`. */
  result: Promise<void>;
  cancel(): void;
}

export interface SpeakOptions extends SpeechOptions {
  /**
   * Called once, when the first sound plays. The `speaking` state begins earlier, because the audio
   * may still have to be made. Never called if speech is cancelled before that.
   */
  onStart?: () => void;
}

export interface Voice extends Subscribable<VoiceSnapshot> {
  readonly language: string;
  readonly allowedListeningModes: readonly ListeningMode[];
  readonly lockedSettings: readonly SettingName[];
  /** True with `setup: 'ask-once'`. `settings.setupDone` says whether it has happened. */
  readonly needsSetup: boolean;
  /** Checks every backend and updates the snapshot. Downloads nothing and asks nothing. */
  check(): Promise<void>;
  /** Picks and loads the backends ahead of their first use. */
  prepare(tasks?: SpeechTask[]): Promise<void>;
  /** Hears one utterance. Stops anything being spoken first. */
  listen(options?: { untilStopped?: boolean }): Listening;
  /** Speaks a text, or a text that is still arriving. Stops listening first. */
  speak(text: string | AsyncIterable<string>, options?: SpeakOptions): Promise<void>;
  /**
   * Makes a text ready that will probably be spoken soon, so that it starts without a pause. Pass
   * the same `pronunciations` to `speak()`. Does nothing unless a synthesis backend is loaded, which
   * `prepare()` does. Only the first two sentences are made, since the rest follows during speech.
   */
  prepareSpeech(text: string, options?: SpeechOptions): void;
  /**
   * Hears one utterance with the given backend, even if it is not the first choice or its estimate
   * failed. Never falls back to another one. Cancelling also stops its download.
   */
  tryListening(backendId: string): Listening;
  /** Speaks with the given backend, under the same rules. `stop` cancels it. */
  trySpeaking(backendId: string, text: string): Speaking;
  /** Shows the `thinking` state while the app works on a reply. Speaking ends it. */
  setThinking(thinking: boolean): void;
  /** Cancels listening, speaking, loading and any open question. */
  stop(): void;
  /** Changes and saves the given settings. A value of undefined restores the default. */
  updateSettings(patch: SettingsPatch): void;
  openSettings(): void;
  closeSettings(): void;
  /** Ends the one-time setup that `setup: 'ask-once'` waits for. */
  completeSetup(): void;
  dispose(): void;
}

interface Tasks {
  recognition: { backend: RecognitionBackend; session: RecognitionSession };
  synthesis: { backend: SynthesisBackend; session: SynthesisSession };
}

interface Loaded<T extends SpeechTask> {
  backend: Tasks[T]['backend'];
  session: Tasks[T]['session'];
  options: OptionSpec[];
}

/** How much of a text `prepareSpeech()` makes ready. A backend keeps only a few sentences. */
const preparedSentences = 2;

type QuestionBody = Question extends infer Q
  ? Q extends unknown
    ? Omit<Q, 'answer'>
    : never
  : never;

export function createVoice(config: VoiceConfig = {}): Voice {
  const backends = { recognition: config.recognition ?? [], synthesis: config.synthesis ?? [] };
  for (const task of ['recognition', 'synthesis'] as const) assertBackends(task, backends[task]);

  const language = config.language ?? 'en';
  const allowedModes = config.listening?.allowed ?? ['pause-while-speaking', 'push-to-talk'];
  const defaultMode = config.listening?.default ?? allowedModes[0];
  if (!defaultMode || !allowedModes.includes(defaultMode)) {
    throw new VoiceError('invalid-config', 'The default listening mode must be an allowed mode');
  }
  const locked = config.locked ?? [];
  const storageKey = config.storageKey ?? 'speech-cascade';
  const storage = config.storage === null ? undefined : (config.storage ?? browserStorage());

  const modeOf = (settings: Settings): ListeningMode =>
    settings.listeningMode && allowedModes.includes(settings.listeningMode)
      ? settings.listeningMode
      : defaultMode;

  const initialSettings = readSettings(storage, storageKey, locked);
  const store = createStore<VoiceSnapshot>({
    state: 'idle',
    progress: null,
    partial: '',
    error: null,
    question: null,
    recognition: [],
    synthesis: [],
    active: {},
    device: null,
    settings: initialSettings,
    settingsOpen: false,
    listeningMode: modeOf(initialSettings),
  });

  let disposed = false;
  let thinking = false;
  let activity: 'listening' | 'thinking' | 'speaking' | null = null;
  /** Aborts the current listen or speak. */
  let current: AbortController | null = null;
  /** Aborts loading and open questions. Shared, because both tasks load through one queue. */
  let loading = new AbortController();
  let queue: Promise<unknown> = Promise.resolve();
  /** Open while the one-time setup is on screen. */
  let setup: { done: Promise<void>; finish(): void; cancel(): void } | null = null;
  /** What waits for the setup to finish, kept aside while the user tries backends in it. */
  let held: AbortController | null = null;
  const loaded: { [T in SpeechTask]?: Loaded<T> } = {};
  /** Backends to skip until the settings change or the page reloads. */
  const skipped = new Map<Backend, { code: 'declined' } | { code: 'failed'; message: string }>();

  function refresh(patch: Partial<VoiceSnapshot> = {}): void {
    const next = { ...store.snapshot, ...patch };
    let state: VoiceState = 'idle';
    if (next.error) state = 'error';
    else if (activity) state = activity;
    else if (next.progress) state = 'downloading';
    else if (thinking) state = 'thinking';
    else if (loaded.recognition || loaded.synthesis) state = 'ready';
    store.update({ ...patch, state });
  }

  function report(error: unknown): VoiceError {
    const known =
      error instanceof VoiceError
        ? error
        : new VoiceError('backend-failed', messageOf(error), { cause: error });
    if (!isCancelled(known) && !disposed) refresh({ error: known });
    return known;
  }

  function assertAlive(): void {
    if (disposed) throw new VoiceError('cancelled', 'This voice has been disposed');
  }

  // Choosing a backend

  function ordered<Item>(task: SpeechTask, list: Item[], idOf: (item: Item) => string): Item[] {
    const order = store.snapshot.settings.order[task] ?? [];
    const rank = (item: Item): number => {
      const index = order.indexOf(idOf(item));
      return index < 0 ? order.length : index;
    };
    return [...list].sort((a, b) => rank(a) - rank(b));
  }

  function applySkipped<B extends Backend>(candidates: Candidate<B>[]): Candidate<B>[] {
    return candidates.map((candidate) => {
      const reason = skipped.get(candidate.backend);
      return reason ? { ...candidate, verdict: { status: 'unavailable', reason } } : candidate;
    });
  }

  async function evaluate(): Promise<void> {
    const device = store.snapshot.device ?? (await detectDevice(config.wasmThreads));
    const { settings } = store.snapshot;
    const context = { language, device };
    const smaller = (a: number | undefined, b: number | undefined): number =>
      Math.min(a ?? Infinity, b ?? Infinity);
    const limits: Limits = {
      maxDownloadMB: smaller(config.limits?.maxDownloadMB, settings.maxDownloadMB),
      maxRealTimeFactor: smaller(config.limits?.maxRealTimeFactor ?? 1, settings.maxRealTimeFactor),
    };
    const budget = memoryBudget(device, {
      gpuMemoryMB: settings.gpuMemoryMB,
      reserveGpuMemoryMB: config.reserve?.gpuMemoryMB ?? 0,
    });
    const { overrides } = settings;
    const recognition = applySkipped(
      await checkBackends(
        ordered('recognition', backends.recognition, (item) => item.id),
        context,
        {
          limits,
          budget,
          overrides,
          saved: settings.options,
        },
      ),
    );
    // Recognition is chosen first, and synthesis has to fit in what it leaves.
    const chosen =
      recognition.find((item) => item.backend === loaded.recognition?.backend) ??
      recognition.find(isUsable);
    const synthesis = applySkipped(
      await checkBackends(
        ordered('synthesis', backends.synthesis, (item) => item.id),
        context,
        {
          limits,
          budget: deduct(budget, chosen?.verdict.estimate),
          overrides,
          saved: settings.options,
        },
      ),
    );
    store.update({ device, recognition, synthesis });
  }

  function ask(body: QuestionBody, signal: AbortSignal): Promise<boolean> {
    return new Promise((resolve, reject) => {
      const close = (): void => {
        signal.removeEventListener('abort', abort);
        refresh({ question: null });
      };
      const abort = (): void => {
        close();
        reject(cancelled());
      };
      if (signal.aborted) return reject(cancelled());
      signal.addEventListener('abort', abort);
      const answer = (yes: boolean): void => {
        // A second click must not answer the next question.
        if (store.snapshot.question !== question) return;
        close();
        resolve(yes);
      };
      const question = { ...body, answer } as Question;
      refresh({ question });
    });
  }

  /** Returns false if the user says no to anything the backend needs. */
  async function agreed(candidate: Candidate, signal: AbortSignal): Promise<boolean> {
    const { backend, verdict } = candidate;
    if (
      backend.dataLocation.kind !== 'on-device' &&
      config.askBeforeOffDevice !== false &&
      !store.snapshot.settings.consents.includes(backend.id)
    ) {
      if (!(await ask({ kind: 'off-device', backend }, signal))) return false;
      save({ consents: [...store.snapshot.settings.consents, backend.id] });
    }
    const downloadMB = verdict.estimate?.downloadMB;
    if (verdict.needsDownload && (downloadMB ?? Infinity) > (config.limits?.askAboveMB ?? 100)) {
      return ask(
        { kind: 'download', backend, ...(downloadMB === undefined ? {} : { downloadMB }) },
        signal,
      );
    }
    return true;
  }

  async function waitForSetup(): Promise<void> {
    if (config.setup !== 'ask-once' || store.snapshot.settings.setupDone) return;
    if (!setup) {
      let finish: () => void = () => undefined;
      let cancel: () => void = () => undefined;
      const done = new Promise<void>((resolve, reject) => {
        finish = resolve;
        cancel = () => reject(cancelled());
      });
      done.catch(() => undefined);
      setup = { done, finish, cancel };
      evaluate().catch(() => undefined);
      store.update({ settingsOpen: true });
    }
    await setup.done;
  }

  function cancelSetup(): void {
    if (!setup) return;
    setup.cancel();
    setup = null;
    store.update({ settingsOpen: false });
  }

  /** With `only`, loads that backend or fails. Without, loads the first one that works. */
  async function choose<T extends SpeechTask>(
    task: T,
    signal: AbortSignal,
    only?: string,
  ): Promise<Loaded<T>> {
    const present = loaded[task];
    if (present && (!only || present.backend.id === only)) return present as Loaded<T>;
    if (present) unload(task);
    if (only) {
      // Asking for it by name gives it another chance.
      for (const backend of skipped.keys()) if (backend.id === only) skipped.delete(backend);
    }
    for (;;) {
      if (signal.aborted) throw cancelled();
      await evaluate();
      const candidates: Candidate[] = store.snapshot[task];
      const candidate = only
        ? candidates.find((item) => item.backend.id === only && isTryable(item))
        : candidates.find(isUsable);
      if (!candidate) {
        const which = only ? `The ${task} backend "${only}" cannot` : `No ${task} backend can`;
        throw new VoiceError('unavailable', `${which} be used on this device`);
      }
      const backend = candidate.backend as Tasks[T]['backend'];
      if (!(await agreed(candidate, signal))) {
        if (only) throw cancelled();
        skipped.set(backend, { code: 'declined' });
        continue;
      }
      try {
        const session = await load(backend, signal);
        const { verdict } = candidate;
        const options = verdict.options ?? backend.options;
        const result = { backend, session, options } as Loaded<T>;
        Object.assign(loaded, { [task]: result });
        refresh({ progress: null, active: { ...store.snapshot.active, [task]: backend.id } });
        return result;
      } catch (error) {
        refresh({ progress: null });
        if (signal.aborted) throw cancelled();
        skipped.set(backend, { code: 'failed', message: messageOf(error) });
        if (only) {
          await evaluate();
          throw error;
        }
      }
    }
  }

  async function load(backend: Backend, signal: AbortSignal): Promise<unknown> {
    const session = await backend.load({
      language,
      device: store.snapshot.device!,
      options: store.snapshot.settings.options[backend.id] ?? {},
      signal,
      onProgress: (progress) => {
        if (!signal.aborted) refresh({ progress });
      },
    });
    if (signal.aborted) {
      session.dispose();
      throw cancelled();
    }
    return session;
  }

  /** One at a time, so that questions never overlap and memory is counted in order. */
  async function ensure<T extends SpeechTask>(task: T, only?: string): Promise<Loaded<T>> {
    // The setup itself lets the user try backends, so those do not wait for it.
    if (!only) await waitForSetup();
    const { signal } = loading;
    const result = queue.then(() => choose(task, signal, only));
    queue = result.catch(() => undefined);
    return result;
  }

  function unload(task: SpeechTask): void {
    loaded[task]?.session.dispose();
    delete loaded[task];
    const active = { ...store.snapshot.active };
    delete active[task];
    refresh({ active });
  }

  /** Runs `work` on the chosen backend, moving to the next one each time a backend breaks. */
  async function withBackend<T extends SpeechTask, R>(
    task: T,
    signal: AbortSignal,
    only: string | undefined,
    work: (loaded: Loaded<T>) => Promise<R>,
  ): Promise<R> {
    for (;;) {
      const chosen = await raceAbort(ensure(task, only), signal);
      try {
        return await raceAbort(work(chosen), signal);
      } catch (error) {
        const broken = !(error instanceof VoiceError) || error.code === 'backend-failed';
        if (signal.aborted || !broken) throw error;
        skipped.set(chosen.backend, { code: 'failed', message: messageOf(error) });
        activity = null;
        if (loaded[task] === chosen) unload(task);
        if (only) throw error;
      }
    }
  }

  /** After trying a backend, frees its memory unless it is the one that would be used anyway. */
  function endTrial(task: SpeechTask): void {
    const candidates: Candidate[] = store.snapshot[task];
    if (loaded[task] && candidates.find(isUsable)?.backend !== loaded[task].backend) unload(task);
    evaluate().catch(() => undefined);
  }

  function optionValues(chosen: Loaded<SpeechTask>): Record<string, OptionValue> {
    const saved = store.snapshot.settings.options[chosen.backend.id] ?? {};
    return Object.fromEntries(
      chosen.options.map((spec) => {
        const value = saved[spec.id];
        return [spec.id, value !== undefined && fits(spec, value) ? value : spec.default];
      }),
    );
  }

  // Listening and speaking

  /** Listening and speaking replace each other, so that the voice never hears itself. */
  function begin(): AbortController {
    assertAlive();
    current?.abort();
    current = new AbortController();
    activity = null;
    refresh({ error: null, partial: '' });
    return current;
  }

  /** Like `begin()`, but leaves alone whatever is waiting for the setup to finish. */
  function beginTrial(): AbortController {
    if (setup && !held) {
      held = current;
      current = null;
    }
    return begin();
  }

  function end(controller: AbortController): void {
    if (current !== controller) return;
    current = held;
    held = null;
    activity = null;
    refresh({ partial: '' });
  }

  async function explainMicrophone(signal: AbortSignal): Promise<void> {
    const permission = await microphonePermission();
    if (permission === 'denied') {
      throw new VoiceError('microphone-denied', 'The browser is blocking the microphone');
    }
    if (permission === 'granted' || store.snapshot.settings.microphoneExplained) return;
    if (!(await ask({ kind: 'microphone' }, signal))) throw cancelled();
    save({ microphoneExplained: true });
  }

  function listen(options: { untilStopped?: boolean } = {}, only?: string): Listening {
    const controller = only ? beginTrial() : begin();
    const { signal } = controller;
    let recognition: Recognition | null = null;
    let stopped = false;

    const run = async (): Promise<string> => {
      try {
        return await withBackend('recognition', signal, only, async (chosen) => {
          await explainMicrophone(signal);
          // Released before listening began, so there is nothing to hear.
          if (stopped) return '';
          if (signal.aborted) throw cancelled();
          recognition = chosen.session.listen({
            language,
            options: optionValues(chosen),
            untilStopped: options.untilStopped ?? false,
            signal,
            onPartial: (partial) => {
              if (!signal.aborted) refresh({ partial });
            },
            onAudioEnd: () => {
              if (signal.aborted) return;
              activity = 'thinking';
              refresh();
            },
          });
          activity = 'listening';
          refresh();
          return (await recognition.result).trim();
        });
      } catch (error) {
        if (signal.aborted) throw cancelled();
        end(controller);
        throw report(error);
      } finally {
        end(controller);
        if (only) endTrial('recognition');
      }
    };

    const result = run();
    // Callers may only want the snapshot, so an ignored result must not count as unhandled.
    result.catch(() => undefined);
    return {
      result,
      stop: () => {
        stopped = true;
        recognition?.stop();
      },
      cancel: () => {
        if (only && current === controller) abortLoading();
        controller.abort();
        end(controller);
      },
    };
  }

  const requestFor = (
    chosen: Loaded<'synthesis'>,
    { pronunciations }: SpeechOptions,
    signal: AbortSignal,
  ): SpeakRequest => ({
    language,
    options: optionValues(chosen),
    signal,
    ...(pronunciations ? { pronunciations } : {}),
  });

  async function speak(
    text: string | AsyncIterable<string>,
    options: SpeakOptions = {},
    controller = begin(),
    only?: string,
  ): Promise<void> {
    const { signal } = controller;
    const source = sentences(text, language);
    let started = false;
    const onStart = (): void => {
      if (started || signal.aborted) return;
      started = true;
      try {
        options.onStart?.();
      } catch (error) {
        // The app's error, which must not count as a broken backend.
        reportError(error);
      }
    };
    try {
      let upcoming = source.next();
      for (;;) {
        const next = await raceAbort(upcoming, signal);
        if (next.done) return;
        upcoming = source.next();
        const following = upcoming;
        // Its error surfaces when its turn comes.
        following.catch(() => undefined);
        await withBackend('synthesis', signal, only, (chosen) => {
          activity = 'speaking';
          thinking = false;
          refresh();
          const request = { ...requestFor(chosen, options, signal), onStart };
          const spoken = chosen.session.speak(next.value, request);
          following.then(
            ({ done, value }) => {
              if (!done && !signal.aborted) chosen.session.prepare?.(value, request, 'next');
            },
            () => undefined,
          );
          return spoken;
        });
      }
    } catch (error) {
      if (signal.aborted) throw cancelled();
      end(controller);
      throw report(error);
    } finally {
      // Closes the app's own stream too, when speaking was cut short.
      source.return(undefined).catch(() => undefined);
      end(controller);
      if (only) endTrial('synthesis');
    }
  }

  function prepareSpeech(text: string, options: SpeechOptions = {}): void {
    const chosen = loaded.synthesis;
    if (!chosen?.session.prepare) return;
    const request = requestFor(chosen, options, new AbortController().signal);
    const prepare = async (): Promise<void> => {
      let count = 0;
      for await (const sentence of sentences(text, language)) {
        if (loaded.synthesis !== chosen) return;
        chosen.session.prepare?.(sentence, request, 'later');
        if (++count === preparedSentences) return;
      }
    };
    // Nobody waits for this. An error surfaces if the text is spoken.
    prepare().catch(() => undefined);
  }

  function trySpeaking(backendId: string, text: string): Speaking {
    const controller = beginTrial();
    const result = speak(text, {}, controller, backendId);
    result.catch(() => undefined);
    return {
      result,
      cancel: () => {
        if (current === controller) abortLoading();
        controller.abort();
        end(controller);
      },
    };
  }

  function abortLoading(): void {
    loading.abort();
    loading = new AbortController();
  }

  function stop(): void {
    held?.abort();
    held = null;
    current?.abort();
    current = null;
    activity = null;
    cancelSetup();
    abortLoading();
    thinking = false;
    refresh({ progress: null, partial: '' });
  }

  // Settings

  function save(patch: SettingsPatch): void {
    const settings = applyPatch(store.snapshot.settings, patch);
    writeSettings(storage, storageKey, settings);
    store.update({ settings, listeningMode: modeOf(settings) });
  }

  const affectsChoice: SettingName[] = [
    'order',
    'overrides',
    'consents',
    'maxDownloadMB',
    'maxRealTimeFactor',
    'gpuMemoryMB',
  ];

  function updateSettings(patch: SettingsPatch): void {
    assertUnlocked(patch, locked);
    save(patch);
    if (!affectsChoice.some((name) => name in patch)) return;
    // The best backend may be a different one now, so choose again on the next use. Whatever waits
    // for the one-time setup goes on waiting.
    if (!setup || held) {
      current?.abort();
      current = held;
      held = null;
      activity = null;
    }
    abortLoading();
    skipped.clear();
    unload('recognition');
    unload('synthesis');
    refresh({
      error: null,
      progress: null,
      partial: '',
      // At once, so that a list on screen does not jump back while the backends are checked.
      recognition: ordered('recognition', store.snapshot.recognition, (item) => item.backend.id),
      synthesis: ordered('synthesis', store.snapshot.synthesis, (item) => item.backend.id),
    });
    evaluate().catch(() => undefined);
  }

  return {
    get snapshot() {
      return store.snapshot;
    },
    subscribe: store.subscribe,
    language,
    allowedListeningModes: allowedModes,
    lockedSettings: locked,
    needsSetup: config.setup === 'ask-once',
    check: evaluate,
    async prepare(tasks) {
      assertAlive();
      refresh({ error: null });
      const wanted = (['recognition', 'synthesis'] as const).filter((task) =>
        tasks ? tasks.includes(task) : backends[task].length > 0,
      );
      try {
        for (const task of wanted) await ensure(task);
      } catch (error) {
        throw report(error);
      }
    },
    listen: (options) => listen(options),
    speak: (text, options) => speak(text, options),
    prepareSpeech,
    tryListening: (backendId) => listen({}, backendId),
    trySpeaking,
    setThinking(value) {
      thinking = value;
      refresh();
    },
    stop,
    updateSettings,
    openSettings: () => store.update({ settingsOpen: true }),
    closeSettings() {
      store.update({ settingsOpen: false });
      // Leaving the one-time setup without finishing it cancels whatever was waiting.
      if (setup) stop();
    },
    completeSetup() {
      if (held) {
        // Stop the trial, and let what was waiting go on.
        current?.abort();
        current = held;
        held = null;
        activity = null;
        abortLoading();
      }
      save({ setupDone: true });
      store.update({ settingsOpen: false });
      setup?.finish();
      setup = null;
    },
    dispose() {
      stop();
      disposed = true;
      unload('recognition');
      unload('synthesis');
    },
  };
}

/** The user may try a backend despite its estimate, but not without a feature it needs. */
function isTryable({ verdict }: Candidate): boolean {
  return verdict.status === 'available' || isOverridable(verdict.reason);
}

function assertBackends(task: SpeechTask, backends: Backend[]): void {
  const ids = new Set<string>();
  for (const backend of backends) {
    if (backend.task !== task) {
      throw new VoiceError('invalid-config', `"${backend.id}" is not a ${task} backend`);
    }
    if (ids.has(backend.id)) {
      throw new VoiceError('invalid-config', `Two ${task} backends have the id "${backend.id}"`);
    }
    ids.add(backend.id);
  }
}

function fits(spec: OptionSpec, value: OptionValue): boolean {
  switch (spec.type) {
    case 'range':
      return typeof value === 'number' && value >= spec.min && value <= spec.max;
    case 'choice':
      return spec.choices.some((choice) => choice.value === value);
    case 'toggle':
      return typeof value === 'boolean';
  }
}

async function microphonePermission(): Promise<PermissionState> {
  try {
    return (await navigator.permissions.query({ name: 'microphone' as PermissionName })).state;
  } catch {
    // Some browsers cannot say, so expect them to prompt.
    return 'prompt';
  }
}

function raceAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = (): void => reject(cancelled());
    if (signal.aborted) abort();
    signal.addEventListener('abort', abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}
