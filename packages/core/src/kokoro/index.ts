import { createPlayer } from '../audio/player.js';
import type { Catalog, CatalogModel, CatalogVoice } from '../catalog.js';
import { defaultCatalog } from '../engine/default-catalog.js';
import type { Engine } from '../engine/engine.js';
import { checkModel, loadModel } from '../engine/model-backend.js';
import { VoiceError } from '../errors.js';
import type { OptionSpec, SpeakRequest, SynthesisBackend, SynthesisSession } from '../types.js';
import { cut, toPhonemes, type Phonemizer } from './phonemes.js';

export { defaultCatalog, type Phonemizer };

export interface KokoroConfig {
  /**
   * Loads the package that turns words into phonemes. Usually `() => import('phonemizer')`.
   *
   * **License:** `phonemizer` contains eSpeak NG, which is GPL-3.0, although its package.json says
   * Apache-2.0. Installing it is your decision, because it can put GPL obligations on your app.
   */
  phonemizer: () => Promise<Phonemizer>;
  catalog?: Catalog;
}

const sampleRate = 24_000;

/** One backend for each synthesis model in the catalog, in the catalog's order. */
export function kokoroBackends(config: KokoroConfig): SynthesisBackend[] {
  return (config.catalog ?? defaultCatalog).models
    .filter((model) => model.task === 'synthesis')
    .map((model) => kokoroBackend(model, config.phonemizer));
}

function kokoroBackend(
  model: CatalogModel,
  loadPhonemizer: KokoroConfig['phonemizer'],
): SynthesisBackend {
  const voices = model.voices ?? [];
  const [first] = voices;
  if (!first) {
    throw new VoiceError('invalid-catalog', `The model "${model.id}" lists no voices`);
  }
  return {
    id: model.id,
    task: 'synthesis',
    name: model.name,
    dataLocation: { kind: 'on-device' },
    usesWasmThreads: model.runtime === 'wasm',
    options: optionsFor(voices, first),
    check: (context) => checkModel(model, context),
    async load(context) {
      const phonemizer = await loadPhonemizer();
      return createSession(await loadModel(model, context), phonemizer, voices, first);
    },
  };
}

function createSession(
  engine: Engine,
  phonemizer: Phonemizer,
  voices: CatalogVoice[],
  first: CatalogVoice,
): SynthesisSession {
  const player = createPlayer();
  /** The next sentence, made while the current one plays. */
  let ready: { key: string; audio: Promise<Float32Array[]> } | undefined;

  const make = (text: string, { options }: SpeakRequest): Promise<Float32Array[]> => {
    const voice = voices.find(({ id }) => id === options['voice']) ?? first;
    const speed = Number(options['rate'] ?? 1);
    const key = JSON.stringify([text, voice.id, speed]);
    if (ready?.key === key) return ready.audio;
    const audio = (async () => {
      const phonemes = await toPhonemes(text, voice.language === 'en-GB', phonemizer);
      return Promise.all(
        cut(phonemes).map((part) =>
          engine.synthesize({ phonemes: part, voice: voice.file.url, speed }),
        ),
      );
    })();
    // speak() reports the error, if the text is ever spoken.
    audio.catch(() => undefined);
    ready = { key, audio };
    return audio;
  };

  return {
    async speak(text, request) {
      const volume = Number(request.options['volume'] ?? 1);
      for (const part of await make(text, request)) {
        await player.play(part, sampleRate, volume, request.signal);
      }
    },
    prepare: (text, request) => void make(text, request),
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
