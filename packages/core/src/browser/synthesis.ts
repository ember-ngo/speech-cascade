import { VoiceError, cancelled } from '../errors.js';
import type { DataLocation, OptionSpec, SpeakRequest, SynthesisBackend } from '../types.js';
import { sameLanguage, withRegion } from './language.js';

/** Voices the browser reports as running on this device. */
export function browserLocalVoices(): SynthesisBackend {
  return backend('browser-local', 'Browser voices, on this device', { kind: 'on-device' }, true);
}

/** Voices that send the text to the browser vendor's servers. */
export function browserRemoteVoices(): SynthesisBackend {
  return backend('browser-remote', 'Browser voices, online', { kind: 'browser-vendor' }, false);
}

function backend(
  id: string,
  name: string,
  dataLocation: DataLocation,
  local: boolean,
): SynthesisBackend {
  const usable = async (language: string): Promise<SpeechSynthesisVoice[]> =>
    (await allVoices()).filter(
      (voice) => voice.localService === local && sameLanguage(voice.lang, language),
    );
  return {
    id,
    task: 'synthesis',
    name,
    dataLocation,
    options: [],
    async check({ language }) {
      if (!supported()) {
        return {
          status: 'unavailable',
          reason: { code: 'not-supported', feature: 'speech-synthesis' },
        };
      }
      const voices = await usable(language);
      return voices.length > 0
        ? { status: 'available', options: optionsFor(voices, language) }
        : { status: 'unavailable', reason: { code: 'language-not-supported', language } };
    },
    async load({ language }) {
      const voices = await usable(language);
      if (voices.length === 0) throw new Error(`No voice speaks "${language}"`);
      return { speak: (text, request) => speak(text, request, voices), dispose: () => undefined };
    },
  };
}

const supported = (): boolean =>
  typeof speechSynthesis !== 'undefined' && typeof SpeechSynthesisUtterance !== 'undefined';

/** Some browsers fill the list only after a moment, and some devices have no voices at all. */
async function allVoices(): Promise<SpeechSynthesisVoice[]> {
  const voices = speechSynthesis.getVoices();
  if (voices.length > 0) return voices;
  await new Promise<void>((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      speechSynthesis.removeEventListener('voiceschanged', done);
      resolve();
    };
    const timer = setTimeout(done, 1000);
    speechSynthesis.addEventListener('voiceschanged', done);
  });
  return speechSynthesis.getVoices();
}

function optionsFor(voices: SpeechSynthesisVoice[], language: string): OptionSpec[] {
  const preferred =
    voices.find((voice) => voice.default) ??
    voices.find((voice) => voice.lang.replace('_', '-') === withRegion(language)) ??
    voices[0]!;
  const range = (id: string, label: string, min: number, max: number): OptionSpec => ({
    type: 'range',
    id,
    label,
    min,
    max,
    step: 0.1,
    default: 1,
  });
  return [
    {
      type: 'choice',
      id: 'voice',
      label: 'Voice',
      choices: voices.map((voice) => ({
        value: voice.voiceURI,
        label: `${voice.name} (${voice.lang})`,
      })),
      default: preferred.voiceURI,
    },
    range('rate', 'Speed', 0.5, 2),
    range('pitch', 'Pitch', 0, 2),
    range('volume', 'Volume', 0, 1),
  ];
}

/** Browsers may collect an utterance while it plays, and its end event is then lost. */
const playing = new Set<SpeechSynthesisUtterance>();

function speak(
  text: string,
  { language, options, signal, onStart }: SpeakRequest,
  voices: SpeechSynthesisVoice[],
): Promise<void> {
  const utterance = new SpeechSynthesisUtterance(text);
  // Always one of this backend's own voices, so that text never goes to a server unannounced.
  const voice = voices.find((item) => item.voiceURI === options['voice']) ?? voices[0]!;
  utterance.voice = voice;
  utterance.lang = voice.lang || withRegion(language);
  utterance.rate = Number(options['rate'] ?? 1);
  utterance.pitch = Number(options['pitch'] ?? 1);
  utterance.volume = Number(options['volume'] ?? 1);

  return new Promise<void>((resolve, reject) => {
    const abort = (): void => {
      speechSynthesis.cancel();
      reject(cancelled());
    };
    if (signal.aborted) return reject(cancelled());
    signal.addEventListener('abort', abort, { once: true });
    const finish = (settle: () => void): void => {
      signal.removeEventListener('abort', abort);
      playing.delete(utterance);
      settle();
    };
    utterance.onstart = () => {
      if (!signal.aborted) onStart?.();
    };
    utterance.onend = () => finish(resolve);
    utterance.onerror = ({ error }) => finish(() => reject(toVoiceError(error)));
    playing.add(utterance);
    speechSynthesis.speak(utterance);
  });
}

function toVoiceError(error: SpeechSynthesisErrorCode): VoiceError {
  switch (error) {
    case 'canceled':
    case 'interrupted':
      return cancelled();
    case 'not-allowed':
      return new VoiceError(
        'needs-user-gesture',
        'The browser allows speech only after the user has clicked or tapped the page',
      );
    default:
      return new VoiceError('backend-failed', `Speech synthesis failed (${error})`);
  }
}
