import { VoiceError, cancelled } from '../errors.js';
import type {
  FromWorker,
  LoadMessage,
  RunMessage,
  SynthesizeMessage,
  ToWorker,
} from './messages.js';
import workerCode from './worker.ts?worker-text';

/** A blocked worker reports nothing in some browsers, so do not wait for it forever. */
const startMs = 10_000;
/** Preparing the model after its download. Slow devices need a while. */
const prepareMs = 120_000;

export interface Engine {
  transcribe(audio: Float32Array, language: string): Promise<string>;
  /** Returns mono audio at 24 kHz. */
  synthesize(request: Omit<SynthesizeMessage, 'type' | 'id'>): Promise<Float32Array>;
  dispose(): void;
}

export function startEngine(
  request: Omit<LoadMessage, 'type'>,
  onProgress: (fraction: number) => void,
  signal: AbortSignal,
): Promise<Engine> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(new Blob([workerCode], { type: 'text/javascript' }));
    let worker: Worker;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let nextId = 0;
    let dead: Error | undefined;
    const waiting = new Map<
      number,
      { resolve(value: unknown): void; reject(error: Error): void }
    >();

    const expect = (ms: number, message: string): void => {
      clearTimeout(timer);
      timer = setTimeout(() => die(new Error(message)), ms);
    };
    const settle = (): void => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      signal.removeEventListener('abort', abort);
      document.removeEventListener('securitypolicyviolation', blocked);
    };
    const die = (error: Error): void => {
      if (dead) return;
      dead = error;
      settle();
      worker?.terminate();
      reject(error);
      for (const item of waiting.values()) item.reject(error);
      waiting.clear();
    };
    const abort = (): void => die(cancelled());
    const blocked = (event: SecurityPolicyViolationEvent): void => {
      if (!event.blockedURI.startsWith('blob')) return;
      die(new Error(`The page's Content Security Policy blocks workers from blob: addresses`));
    };
    const send = (message: ToWorker, transfer: Transferable[] = []): void =>
      worker.postMessage(message, transfer);

    const run = <T>(build: (id: number) => RunMessage, transfer?: Transferable[]): Promise<T> => {
      if (dead) return Promise.reject(dead);
      const id = nextId++;
      return new Promise<T>((resolve, reject) => {
        waiting.set(id, { resolve: resolve as (value: unknown) => void, reject });
        send(build(id), transfer);
      });
    };

    if (signal.aborted) return abort();
    signal.addEventListener('abort', abort);
    document.addEventListener('securitypolicyviolation', blocked);
    try {
      worker = new Worker(url, { type: 'module' });
    } catch (error) {
      return die(new Error('The browser refused to start a worker', { cause: error }));
    }
    expect(startMs, 'The speech worker did not start');
    worker.onerror = (event) => {
      event.preventDefault();
      die(new Error(event.message || 'The speech worker did not start'));
    };
    worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
      switch (data.type) {
        case 'started':
          // From here on, the worker itself notices a download that stalls.
          clearTimeout(timer);
          return send({ type: 'load', ...request });
        case 'progress':
          if (data.fraction === 1) expect(prepareMs, 'The model took too long to prepare');
          return onProgress(data.fraction);
        case 'loaded':
          settle();
          return resolve({
            transcribe: (audio, language) =>
              run(
                (id) => ({ type: 'transcribe', id, audio, language }),
                [audio.buffer as ArrayBuffer],
              ),
            synthesize: (request) => run((id) => ({ type: 'synthesize', id, ...request })),
            dispose: () => die(cancelled()),
          });
        case 'result':
          waiting.get(data.id)?.resolve(data.value);
          waiting.delete(data.id);
          return;
        case 'error': {
          const error = new VoiceError('backend-failed', data.message);
          if (data.id === undefined) return die(error);
          waiting.get(data.id)?.reject(error);
          waiting.delete(data.id);
        }
      }
    };
  });
}
