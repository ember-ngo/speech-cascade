import { VoiceError, cancelled } from '../errors.js';
import type { ListenRequest, Recognition, RecognitionBackend } from '../types.js';
import { withRegion } from './language.js';

// The parts of the Web Speech API used here. TypeScript does not include them yet.
interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  processLocally?: boolean;
  onresult: ((event: ResultEvent) => void) | null;
  onerror: ((event: { error: string; message?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

interface ResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}

interface LanguageRequest {
  langs: string[];
  processLocally: boolean;
}

interface SpeechRecognitionClass {
  new (): SpeechRecognitionLike;
  available?(
    request: LanguageRequest,
  ): Promise<'available' | 'downloadable' | 'downloading' | 'unavailable'>;
  install?(request: LanguageRequest): Promise<boolean>;
}

function api(): SpeechRecognitionClass | undefined {
  const scope = globalThis as {
    SpeechRecognition?: SpeechRecognitionClass;
    webkitSpeechRecognition?: SpeechRecognitionClass;
  };
  return scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
}

const notSupported = {
  status: 'unavailable',
  reason: { code: 'not-supported', feature: 'speech-recognition' },
} as const;

/** The browser's own recognition, only where the browser promises to keep the voice on the device. */
export function browserOnDeviceRecognition(): RecognitionBackend {
  return {
    id: 'browser-on-device',
    task: 'recognition',
    name: 'Browser, on this device',
    dataLocation: { kind: 'on-device' },
    options: [],
    async check({ language }) {
      const Api = api();
      if (!Api?.available) return notSupported;
      const status = await Api.available({ langs: [withRegion(language)], processLocally: true });
      return status === 'unavailable'
        ? { status: 'unavailable', reason: { code: 'language-not-supported', language } }
        : { status: 'available', needsDownload: status !== 'available' };
    },
    async load({ language, onProgress }) {
      const Api = api();
      if (!Api?.available) throw new Error('This browser cannot recognize speech on the device');
      const request = { langs: [withRegion(language)], processLocally: true };
      if ((await Api.available(request)) !== 'available') {
        onProgress({});
        if (!(await Api.install?.(request))) throw new Error('The language pack did not install');
      }
      return {
        listen: (listenRequest) => listen(Api, listenRequest, true),
        dispose: () => undefined,
      };
    },
  };
}

/** The browser's own recognition. Most browsers send the voice to a server and do not say so. */
export function browserDefaultRecognition(): RecognitionBackend {
  return {
    id: 'browser-default',
    task: 'recognition',
    name: 'Browser',
    dataLocation: { kind: 'browser-vendor' },
    options: [],
    check: () => Promise.resolve(api() ? { status: 'available' } : notSupported),
    load() {
      const Api = api();
      if (!Api) return Promise.reject(new Error('This browser cannot recognize speech'));
      return Promise.resolve({
        listen: (request) => listen(Api, request, false),
        dispose: () => undefined,
      });
    },
  };
}

function listen(
  Api: SpeechRecognitionClass,
  request: ListenRequest,
  processLocally: boolean,
): Recognition {
  const recognition = new Api();
  recognition.lang = withRegion(request.language);
  recognition.continuous = request.untilStopped;
  recognition.interimResults = true;
  if (processLocally) recognition.processLocally = true;

  const result = new Promise<string>((resolve, reject) => {
    const { signal } = request;
    const abort = (): void => {
      recognition.abort();
      reject(cancelled());
    };
    let heard = '';
    recognition.onresult = ({ results }) => {
      heard = Array.from(results, (item) => item[0]?.transcript ?? '').join('');
      request.onPartial(heard);
    };
    recognition.onerror = ({ error, message }) => {
      // Silence is an empty result. The end event follows, and resolves it.
      if (error !== 'no-speech') reject(toVoiceError(error, message));
    };
    recognition.onend = () => {
      signal.removeEventListener('abort', abort);
      resolve(heard);
    };
    if (signal.aborted) return reject(cancelled());
    signal.addEventListener('abort', abort, { once: true });
    recognition.start();
  });
  return { result, stop: () => recognition.stop() };
}

function toVoiceError(error: string, message?: string): VoiceError {
  const detail = message ? `${error}: ${message}` : error;
  switch (error) {
    case 'aborted':
      return cancelled();
    case 'not-allowed':
      return new VoiceError('microphone-denied', 'The browser is blocking the microphone');
    case 'audio-capture':
      return new VoiceError('no-microphone', 'No working microphone was found');
    default:
      return new VoiceError('backend-failed', `Speech recognition failed (${detail})`);
  }
}
