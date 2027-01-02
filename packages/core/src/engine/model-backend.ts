import { estimateModel, type CatalogFile, type CatalogModel } from '../catalog.js';
import type { CheckContext, LoadContext, Verdict } from '../types.js';
import { engineFiles } from './engine-files.js';
import type { Engine } from './engine.js';
import { areCached } from './files.js';

export const baseLanguage = (language: string): string => language.split('-')[0]!.toLowerCase();

export const modelFiles = (model: CatalogModel): CatalogFile[] => [
  ...model.files,
  ...(model.voices ?? []).map((voice) => voice.file),
];

export async function checkModel(
  model: CatalogModel,
  { language, device }: CheckContext,
  /** Files that the backend loads besides the model. */
  extraFiles: readonly CatalogFile[] = [],
): Promise<Verdict> {
  const needsF16 = model.files.some(({ url }) => /f16\.onnx$/.test(new URL(url).pathname));
  const supported =
    model.runtime === 'wasm'
      ? device.wasm
      : device.webgpu !== null && (device.webgpu.shaderF16 || !needsF16);
  if (!supported) {
    return { status: 'unavailable', reason: { code: 'not-supported', feature: model.runtime } };
  }
  if (!model.languages.includes(baseLanguage(language))) {
    return { status: 'unavailable', reason: { code: 'language-not-supported', language } };
  }
  const { mjs, wasm } = engineFiles[model.runtime];
  const files = [...modelFiles(model), ...extraFiles, mjs, wasm];
  return {
    status: 'available',
    estimate: estimateModel({ ...model, files }, device),
    needsDownload: !(await areCached(files)),
  };
}

export async function loadModel(
  model: CatalogModel,
  { device, signal, onProgress }: LoadContext,
): Promise<Engine> {
  // Ask the browser not to clear the model when it runs low on space. It may say no.
  navigator.storage?.persist?.().catch(() => undefined);
  const { startEngine } = await import('./engine.js');
  return startEngine(
    {
      task: model.task,
      runtime: model.runtime,
      files: modelFiles(model),
      engine: engineFiles[model.runtime],
      threads: Math.min(4, device.wasmThreads.count),
    },
    (fraction) => onProgress({ fraction }),
    signal,
  );
}
