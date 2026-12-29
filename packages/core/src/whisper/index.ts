import { estimateModel, type Catalog, type CatalogModel } from '../catalog.js';
import type { ListenRequest, Recognition, RecognitionBackend, Verdict } from '../types.js';
import { openMicrophone, to16kHz } from '../audio/microphone.js';
import { SpeechDetector } from '../audio/speech-detector.js';
import { defaultCatalog } from './default-catalog.js';
import { engineFiles } from './engine-files.js';
import type { Engine } from './engine.js';
import { areCached } from './files.js';

export { defaultCatalog };

/** Without speech for this long, an utterance ends empty. */
const noSpeechMs = 8000;
/** Kept from before speech was noticed, so that its first sound is not cut off. */
const leadMs = 300;
/** Longer utterances end here, unless the user decides when to stop. */
const longestMs = 30_000;

/** One backend for each recognition model in the catalog, in the catalog's order. */
export function whisperBackends(catalog: Catalog = defaultCatalog): RecognitionBackend[] {
  return catalog.models.filter((model) => model.task === 'recognition').map(whisperBackend);
}

function whisperBackend(model: CatalogModel): RecognitionBackend {
  const engine = engineFiles[model.runtime];
  const files = [...model.files, engine.mjs, engine.wasm];
  const needsF16 = model.files.some(({ url }) => /f16\.onnx$/.test(new URL(url).pathname));
  return {
    id: model.id,
    task: 'recognition',
    name: model.name,
    dataLocation: { kind: 'on-device' },
    options: [],
    async check({ language, device }): Promise<Verdict> {
      const supported =
        model.runtime === 'wasm'
          ? device.wasm
          : device.webgpu !== null && (device.webgpu.shaderF16 || !needsF16);
      if (!supported) {
        return {
          status: 'unavailable',
          reason: { code: 'not-supported', feature: model.runtime },
        };
      }
      if (!model.languages.includes(baseLanguage(language))) {
        return { status: 'unavailable', reason: { code: 'language-not-supported', language } };
      }
      return {
        status: 'available',
        estimate: estimateModel({ ...model, files }, device),
        needsDownload: !(await areCached(files)),
      };
    },
    async load({ device, signal, onProgress }) {
      // Ask the browser not to clear the model when it runs low on space. It may say no.
      navigator.storage?.persist?.().catch(() => undefined);
      const { startEngine } = await import('./engine.js');
      const running = await startEngine(
        {
          runtime: model.runtime,
          files: model.files,
          engine,
          threads: Math.min(4, device.wasmThreads.count),
        },
        (fraction) => onProgress({ fraction }),
        signal,
      );
      return { listen: (request) => listen(running, request), dispose: () => running.dispose() };
    },
  };
}

function listen(engine: Engine, request: ListenRequest): Recognition {
  let finish: () => void = () => undefined;
  const finished = new Promise<void>((resolve) => (finish = resolve));

  const run = async (): Promise<string> => {
    const detector = new SpeechDetector();
    const frames: Float32Array[] = [];
    let elapsed = 0;
    const microphone = await openMicrophone((frame, sampleRate) => {
      frames.push(frame);
      detector.push(frame, sampleRate);
      elapsed += (frame.length / sampleRate) * 1000;
      if (request.untilStopped) return;
      const silent = detector.startedAt === undefined && elapsed >= noSpeechMs;
      if (detector.ended || silent || elapsed >= longestMs) finish();
    }, request.signal);
    await finished;
    microphone.close();
    // Whisper invents words when it is given silence.
    if (detector.startedAt === undefined) return '';
    request.onAudioEnd();
    const audio = await to16kHz(
      frames,
      microphone.sampleRate,
      Math.max(0, detector.startedAt - leadMs),
    );
    return cleanTranscript(await engine.transcribe(audio, baseLanguage(request.language)));
  };
  return { result: run(), stop: () => finish() };
}

/** Removes Whisper's notes about sounds, such as `[BLANK_AUDIO]` or `(music)`. */
export function cleanTranscript(text: string): string {
  return text
    .replace(/\[[^\]]*\]|\([^)]*\)|♪/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const baseLanguage = (language: string): string => language.split('-')[0]!.toLowerCase();
