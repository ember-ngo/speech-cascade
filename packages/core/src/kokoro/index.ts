import { createPlayer } from '../audio/player.js';
import type { Accent, Catalog, CatalogFile, CatalogModel, CatalogVoice } from '../catalog.js';
import { defaultCatalog, defaultDictionaries, kokoroWebGpu } from '../engine/default-catalog.js';
import type { Engine } from '../engine/engine.js';
import { checkModel, loadModel, modelFiles } from '../engine/model-backend.js';
import { VoiceError } from '../errors.js';
import type {
  LoadContext,
  OptionSpec,
  OptionValue,
  SpeakRequest,
  SynthesisBackend,
  SynthesisSession,
} from '../types.js';
import { createAudioCache, type CachedAudio, type Priority } from './audio-cache.js';
import type { EnglishPhonemizer } from './english/index.js';
import { cut, toPhonemes, type Phonemizer } from './phonemes.js';

export { defaultCatalog, kokoroWebGpu, type Phonemizer };

export interface KokoroConfig {
  /**
   * Replaces the built-in English phonemizer. `() => import('phonemizer')` fits.
   *
   * **License:** the npm package `phonemizer` contains eSpeak NG, which is GPL-3.0, although its
   * package.json says Apache-2.0. Installing it is your decision, because it can put GPL
   * obligations on your app. The built-in phonemizer has no such code.
   */
  phonemizer?: () => Promise<Phonemizer>;
  catalog?: Catalog;
  /**
   * Called once for each word that could only be guessed, so that you can add it to
   * `pronunciations`. A phonemizer of your own does not report any.
   */
  onUnknownWord?: (word: string) => void;
}

const sampleRate = 24_000;

/** One backend for each synthesis model in the catalog, in the catalog's order. */
export function kokoroBackends(config: KokoroConfig = {}): SynthesisBackend[] {
  const catalog = config.catalog ?? defaultCatalog;
  const reported = new Set<string>();
  const shared: Shared = {
    loadPhonemizer: config.phonemizer,
    dictionaries: { ...defaultDictionaries, ...catalog.dictionaries },
    onGuessed(words) {
      for (const word of words) {
        if (reported.has(word.toLowerCase())) continue;
        reported.add(word.toLowerCase());
        try {
          config.onUnknownWord?.(word);
        } catch (error) {
          // The app's error, which must not count as a broken voice.
          reportError(error);
        }
      }
    },
  };
  return catalog.models
    .filter((model) => model.task === 'synthesis')
    .map((model) => kokoroBackend(model, shared));
}

interface Shared {
  /** Undefined for the built-in one. */
  loadPhonemizer: KokoroConfig['phonemizer'];
  dictionaries: Record<Accent, CatalogFile[]>;
  onGuessed(words: readonly string[]): void;
}

/** Turns a text into phonemes, for one voice. */
interface Reader {
  /** False if reading would first have to download something. */
  isReady(voice: CatalogVoice): boolean;
  read(text: string, voice: CatalogVoice, request: SpeakRequest): Promise<string>;
  /** Whether `pronunciations` make a difference. */
  usesPronunciations: boolean;
}

function kokoroBackend(model: CatalogModel, shared: Shared): SynthesisBackend {
  const voices = model.voices ?? [];
  const [first] = voices;
  if (!first) {
    throw new VoiceError('invalid-catalog', `The model "${model.id}" lists no voices`);
  }
  const pick = (options: Readonly<Record<string, OptionValue>> = {}): CatalogVoice =>
    voices.find(({ id }) => id === options['voice']) ?? first;
  return {
    id: model.id,
    task: 'synthesis',
    name: model.name,
    dataLocation: { kind: 'on-device' },
    usesWasmThreads: model.runtime === 'wasm',
    options: optionsFor(voices, first),
    check: (context) =>
      checkModel(
        model,
        context,
        shared.loadPhonemizer ? [] : shared.dictionaries[accentOf(pick(context.options))],
      ),
    async load(context) {
      if (shared.loadPhonemizer) {
        const reader = customReader(await shared.loadPhonemizer());
        return createSession(await loadModel(model, context), reader, pick);
      }
      const accent = accentOf(pick(context.options));
      const { engine, english } = await loadWithEnglish(model, accent, shared, context);
      return createSession(engine, englishReader(english, shared.onGuessed), pick);
    },
  };
}

const accentOf = (voice: CatalogVoice): Accent => (voice.language === 'en-GB' ? 'en-GB' : 'en-US');

/** Loads the model and one accent's dictionaries side by side, as one download. */
async function loadWithEnglish(
  model: CatalogModel,
  accent: Accent,
  { dictionaries }: Shared,
  context: LoadContext,
): Promise<{ engine: Engine; english: EnglishPhonemizer }> {
  const { createEnglishPhonemizer } = await import('./english/index.js');
  const english = createEnglishPhonemizer(dictionaries);
  // When one of the two fails, the other one has to stop as well.
  const stop = new AbortController();
  const abort = (): void => stop.abort();
  if (context.signal.aborted) abort();
  context.signal.addEventListener('abort', abort);

  const size = (files: readonly CatalogFile[]): number =>
    files.reduce((sum, file) => sum + file.bytes, 0);
  const share = size(dictionaries[accent]) / size([...modelFiles(model), ...dictionaries[accent]]);
  const done = { words: 0, model: 0 };
  const report = (part: Partial<typeof done>): void => {
    Object.assign(done, part);
    context.onProgress({ fraction: done.words * share + done.model * (1 - share) });
  };

  const engine = loadModel(model, {
    ...context,
    signal: stop.signal,
    onProgress: ({ fraction = 0 }) => report({ model: fraction }),
  });
  try {
    const words = english.load(accent, (fraction) => report({ words: fraction }), stop.signal);
    await Promise.all([engine, words.then(() => report({ words: 1 }))]);
    return { engine: await engine, english };
  } catch (error) {
    stop.abort();
    engine.then(
      (item) => item.dispose(),
      () => undefined,
    );
    throw error;
  } finally {
    context.signal.removeEventListener('abort', abort);
  }
}

function customReader(phonemizer: Phonemizer): Reader {
  return {
    isReady: () => true,
    read: (text, voice) => toPhonemes(text, voice.language === 'en-GB', phonemizer),
    usesPronunciations: false,
  };
}

function englishReader(english: EnglishPhonemizer, onGuessed: Shared['onGuessed']): Reader {
  return {
    isReady: (voice) => english.has(accentOf(voice)),
    async read(text, voice, { pronunciations }) {
      const { phonemes, guessed } = await english.phonemize(text, accentOf(voice), pronunciations);
      onGuessed(guessed);
      return phonemes;
    },
    usesPronunciations: true,
  };
}

function createSession(
  engine: Engine,
  reader: Reader,
  pick: (options: SpeakRequest['options']) => CatalogVoice,
): SynthesisSession {
  const player = createPlayer();
  const cache = createAudioCache();

  const make = (text: string, request: SpeakRequest, priority: Priority): CachedAudio => {
    const voice = pick(request.options);
    const speed = Number(request.options['rate'] ?? 1);
    const pronunciations = reader.usesPronunciations
      ? Object.entries(request.pronunciations ?? {}).sort(([a], [b]) => (a < b ? -1 : 1))
      : [];
    const key = JSON.stringify([text, voice.id, speed, pronunciations]);
    return cache.get(key, priority, async (run) => {
      const phonemes = await reader.read(text, voice, request);
      return Promise.all(
        cut(phonemes).map((part) =>
          run(() => engine.synthesize({ phonemes: part, voice: voice.file.url, speed })),
        ),
      );
    });
  };

  return {
    async speak(text, request) {
      const volume = Number(request.options['volume'] ?? 1);
      const item = make(text, request, 'now');
      const stopped = (): void => cache.cancel(item);
      request.signal.addEventListener('abort', stopped, { once: true });
      try {
        for (const part of await item.audio) {
          await player.play(part, sampleRate, volume, request.signal, request.onStart);
        }
        cache.spoken(item);
      } catch (error) {
        stopped();
        throw error;
      } finally {
        request.signal.removeEventListener('abort', stopped);
      }
    },
    prepare(text, request, priority = 'next') {
      if (!reader.isReady(pick(request.options))) return;
      const item = make(text, request, priority);
      request.signal.addEventListener('abort', () => cache.cancel(item), { once: true });
    },
    dispose() {
      engine.dispose();
      player.close();
    },
  };
}

function optionsFor(voices: CatalogVoice[], first: CatalogVoice): OptionSpec[] {
  return [
    {
      type: 'choice',
      id: 'voice',
      label: 'Voice',
      choices: voices.map(({ id, name, language }) => ({
        value: id,
        label: `${name} (${language})`,
      })),
      default: first.id,
    },
    { type: 'range', id: 'rate', label: 'Speed', min: 0.5, max: 2, step: 0.1, default: 1 },
    { type: 'range', id: 'volume', label: 'Volume', min: 0, max: 1, step: 0.1, default: 1 },
  ];
}
