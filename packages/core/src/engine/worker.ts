// Runs in a worker. The build bundles this file with Transformers.js into a text that engine.ts
// starts from a blob, so that apps need no build configuration.
import {
  AutoTokenizer,
  StyleTextToSpeech2Model,
  Tensor,
  env,
  pipeline,
  type AutomaticSpeechRecognitionPipeline,
  type DataType,
  type PreTrainedTokenizer,
} from '@huggingface/transformers';

import type { CatalogFile } from '../catalog.js';
import { getFiles } from './files.js';
import type {
  FromWorker,
  LoadMessage,
  RunMessage,
  SynthesizeMessage,
  ToWorker,
  TranscribeMessage,
} from './messages.js';

const scope = self as unknown as {
  postMessage(message: FromWorker, transfer?: Transferable[]): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<ToWorker>) => void): void;
  addEventListener(
    type: 'securitypolicyviolation',
    listener: (event: SecurityPolicyViolationEvent) => void,
  ): void;
};

const modelName = 'speech-cascade/model';

let recognizer: AutomaticSpeechRecognitionPipeline | undefined;
let synthesizer:
  | {
      model: StyleTextToSpeech2Model;
      tokenizer: PreTrainedTokenizer;
      voices: Map<string, Float32Array>;
    }
  | undefined;

async function load({ task, runtime, files, engine, threads }: LoadMessage): Promise<void> {
  const contents = await getFiles([...files, engine.mjs, engine.wasm], (fraction) =>
    scope.postMessage({ type: 'progress', fraction }),
  );
  scope.postMessage({ type: 'progress', fraction: 1 });

  // getFiles() has already checked and stored everything, so Transformers.js must not do it again.
  env.useBrowserCache = false;
  env.useWasmCache = false;
  env.allowLocalModels = false;
  Object.assign(env.backends.onnx.wasm!, {
    wasmBinary: contents.get(engine.wasm),
    wasmPaths: {
      mjs: URL.createObjectURL(new Blob([contents.get(engine.mjs)!], { type: 'text/javascript' })),
    },
    numThreads: threads,
  });

  const serve = (input: string | URL): Promise<Response> => {
    const path = new URL(input).pathname.replace(/^.*\/resolve\/main\//, '/');
    const file = files.find(({ url }) => new URL(url).pathname.endsWith(path));
    return Promise.resolve(
      file ? new Response(contents.get(file)) : new Response(null, { status: 404 }),
    );
  };
  const options = { device: runtime, env: { fetch: serve } } as const;
  // The first run prepares the engine. Doing it now keeps the first use quick.
  if (task === 'recognition') {
    recognizer = await pipeline('automatic-speech-recognition', modelName, {
      ...options,
      dtype: {
        encoder_model: precision(files, 'encoder_model'),
        decoder_model_merged: precision(files, 'decoder_model_merged'),
      },
    });
    await recognizer(new Float32Array(16_000), { max_new_tokens: 1 });
  } else {
    const [model, tokenizer] = await Promise.all([
      StyleTextToSpeech2Model.from_pretrained(modelName, {
        ...options,
        dtype: precision(files, 'model'),
      }),
      AutoTokenizer.from_pretrained(modelName, options),
    ]);
    const voices = new Map(
      files
        .filter(({ url }) => url.endsWith('.bin'))
        .map((file) => [file.url, new Float32Array(contents.get(file)!)]),
    );
    synthesizer = { model: model as StyleTextToSpeech2Model, tokenizer, voices };
    const sample = await synthesize({
      phonemes: 'həlˈoʊ',
      voice: [...voices.keys()][0]!,
      speed: 1,
    });
    if (!isPlausible(sample)) throw new Error('The model produces broken audio on this device');
  }
}

/** Transformers.js picks files by precision, which the file names encode. */
function precision(files: CatalogFile[], name: string): DataType {
  for (const { url } of files) {
    const suffix = new URL(url).pathname.split(`/${name}`)[1];
    if (suffix === '.onnx') return 'fp32';
    if (suffix === '_quantized.onnx') return 'q8';
    const match = suffix && /^_([a-z0-9]+)\.onnx$/.exec(suffix);
    if (match) return match[1] as DataType;
  }
  throw new Error(`The catalog lists no ${name} file`);
}

async function transcribe({ audio, language }: TranscribeMessage): Promise<string> {
  const output = await recognizer!(audio, {
    language,
    task: 'transcribe',
    // Whisper hears 30 seconds at a time. Longer recordings are cut into overlapping parts.
    ...(audio.length > 30 * 16_000 ? { chunk_length_s: 30, stride_length_s: 5 } : {}),
  });
  return (Array.isArray(output) ? output : [output]).map((item) => item.text).join(' ');
}

/** Some GPUs compute wrong results without an error: invalid numbers, silence or huge spikes. */
function isPlausible(audio: Float32Array): boolean {
  let peak = 0;
  for (const sample of audio) {
    if (!Number.isFinite(sample)) return false;
    peak = Math.max(peak, Math.abs(sample));
  }
  return peak > 0.01 && peak < 2;
}

async function synthesize({
  phonemes,
  voice,
  speed,
}: Pick<SynthesizeMessage, 'phonemes' | 'voice' | 'speed'>): Promise<Float32Array> {
  const { model, tokenizer, voices } = synthesizer!;
  const { input_ids } = tokenizer(phonemes, { truncation: true }) as { input_ids: Tensor };
  // A voice holds one style of 256 numbers for each length of text, up to 510 tokens.
  const length = Math.min(Math.max(input_ids.dims.at(-1)! - 2, 0), 509);
  const styles = voices.get(voice);
  if (!styles) throw new Error(`The voice ${voice} is not loaded`);
  const { waveform } = (await model({
    input_ids,
    style: new Tensor('float32', styles.slice(length * 256, (length + 1) * 256), [1, 256]),
    speed: new Tensor('float32', [speed], [1]),
  })) as { waveform: Tensor };
  return new Float32Array(waveform.data as Float32Array);
}

const run = (message: RunMessage): Promise<string | Float32Array> =>
  message.type === 'transcribe' ? transcribe(message) : synthesize(message);

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

let queue = Promise.resolve();
scope.addEventListener('message', ({ data }) => {
  queue = queue.then(async () => {
    try {
      if (data.type === 'load') {
        await load(data);
        scope.postMessage({ type: 'loaded' });
      } else {
        const value = await run(data);
        const transfer = typeof value === 'string' ? [] : [value.buffer as ArrayBuffer];
        scope.postMessage({ type: 'result', id: data.id, value }, transfer);
      }
    } catch (error) {
      const id = data.type === 'load' ? {} : { id: data.id };
      scope.postMessage({ type: 'error', ...id, message: messageOf(error) });
    }
  });
});
scope.addEventListener('securitypolicyviolation', ({ effectiveDirective, blockedURI }) =>
  scope.postMessage({
    type: 'error',
    message: `The page's Content Security Policy blocks ${blockedURI} (${effectiveDirective})`,
  }),
);
scope.postMessage({ type: 'started' });
