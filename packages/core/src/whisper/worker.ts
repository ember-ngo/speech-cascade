// Runs in a worker. The build bundles this file with Transformers.js into a text that engine.ts
// starts from a blob, so that apps need no build configuration.
import {
  env,
  pipeline,
  type AutomaticSpeechRecognitionPipeline,
  type DataType,
} from '@huggingface/transformers';

import type { CatalogFile } from '../catalog.js';
import { getFiles } from './files.js';
import type { FromWorker, LoadMessage, ToWorker, TranscribeMessage } from './messages.js';

const scope = self as unknown as {
  postMessage(message: FromWorker): void;
  addEventListener(type: 'message', listener: (event: MessageEvent<ToWorker>) => void): void;
  addEventListener(
    type: 'securitypolicyviolation',
    listener: (event: SecurityPolicyViolationEvent) => void,
  ): void;
};

let recognizer: AutomaticSpeechRecognitionPipeline | undefined;

async function load({ runtime, files, engine, threads }: LoadMessage): Promise<void> {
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
  recognizer = await pipeline('automatic-speech-recognition', 'speech-cascade/model', {
    device: runtime,
    dtype: {
      encoder_model: precision(files, 'encoder_model'),
      decoder_model_merged: precision(files, 'decoder_model_merged'),
    },
    env: { fetch: serve },
  });
  // The first run prepares the engine. Doing it now keeps the first reply quick.
  await recognizer(new Float32Array(16_000), { max_new_tokens: 1 });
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
        scope.postMessage({ type: 'text', id: data.id, text: await transcribe(data) });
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
