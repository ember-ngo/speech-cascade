import type { Catalog, CatalogModel } from '../catalog.js';
import { openMicrophone, to16kHz } from '../audio/microphone.js';
import { SpeechDetector } from '../audio/speech-detector.js';
import { defaultCatalog } from '../engine/default-catalog.js';
import type { Engine } from '../engine/engine.js';
import { baseLanguage, checkModel, loadModel } from '../engine/model-backend.js';
import type { ListenRequest, Recognition, RecognitionBackend } from '../types.js';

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
  return {
    id: model.id,
    task: 'recognition',
    name: model.name,
    dataLocation: { kind: 'on-device' },
    usesWasmThreads: model.runtime === 'wasm',
    options: [],
    check: (context) => checkModel(model, context),
    async load(context) {
      const engine = await loadModel(model, context);
      return { listen: (request) => listen(engine, request), dispose: () => engine.dispose() };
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
