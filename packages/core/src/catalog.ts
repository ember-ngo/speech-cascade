import { VoiceError, messageOf } from './errors.js';
import type { DeviceInfo, Estimate, SpeechTask } from './types.js';

export interface CatalogFile {
  url: string;
  bytes: number;
  /** SHA-256 of the file, as 64 hexadecimal digits. */
  sha256: string;
}

export interface CatalogModel {
  id: string;
  name: string;
  task: SpeechTask;
  /** Language codes without a region, such as `en`. */
  languages: string[];
  runtime: 'webgpu' | 'wasm';
  files: CatalogFile[];
  memoryMB: number;
  /** Estimated on an ordinary laptop. For WASM, on one thread. */
  realTimeFactor: number;
  /** WASM only: the estimate when several threads are available. */
  threadedRealTimeFactor?: number;
  /** An SPDX identifier, such as `MIT`. */
  license: string;
  /** Synthesis only. */
  voices?: CatalogVoice[];
}

export interface CatalogVoice {
  id: string;
  name: string;
  /** With its region, such as `en-GB`. */
  language: string;
  file: CatalogFile;
}

/** The accents that Kokoro's built-in phonemizer can read. */
export type Accent = 'en-US' | 'en-GB';

export interface Catalog {
  version: 1;
  models: CatalogModel[];
  /**
   * Pronunciation dictionaries for synthesis, in misaki's JSON format and in order of trust. An
   * accent that is left out uses the library's own.
   */
  dictionaries?: Partial<Record<Accent, CatalogFile[]>>;
}

/** Checks untrusted JSON and returns it as a catalog. Unknown fields are dropped. */
export function parseCatalog(input: unknown): Catalog {
  const root = object(input, 'catalog');
  if (root['version'] !== 1) fail('version', 'must be 1');
  const models = array(root['models'], 'models').map((item, i) => parseModel(item, `models[${i}]`));
  const ids = new Set<string>();
  for (const { id } of models) {
    if (ids.has(id)) fail('models', `has the id "${id}" more than once`);
    ids.add(id);
  }
  const dictionaries = root['dictionaries'];
  return {
    version: 1,
    models,
    ...(dictionaries === undefined ? {} : { dictionaries: parseDictionaries(dictionaries) }),
  };
}

/** Fetches a catalog. Its hashes are only as trustworthy as the address it comes from. */
export async function loadCatalog(url: string | URL, signal?: AbortSignal): Promise<Catalog> {
  let input: unknown;
  try {
    const response = await fetch(url, signal ? { signal } : {});
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    input = await response.json();
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new VoiceError(
      'invalid-catalog',
      `Could not load the catalog from ${url}: ${messageOf(error)}`,
      { cause: error },
    );
  }
  return parseCatalog(input);
}

export function estimateModel(model: CatalogModel, device: DeviceInfo): Estimate {
  const threaded = model.runtime === 'wasm' && device.wasmThreads.count > 1;
  return {
    downloadMB: model.files.reduce((sum, file) => sum + file.bytes, 0) / (1024 * 1024),
    memoryMB: model.memoryMB,
    memoryPool: model.runtime === 'webgpu' ? 'gpu' : 'system',
    realTimeFactor: (threaded && model.threadedRealTimeFactor) || model.realTimeFactor,
    source: 'estimated',
  };
}

function parseDictionaries(input: unknown): NonNullable<Catalog['dictionaries']> {
  const dictionaries = object(input, 'dictionaries');
  const result: NonNullable<Catalog['dictionaries']> = {};
  for (const accent of ['en-US', 'en-GB'] as const) {
    if (dictionaries[accent] === undefined) continue;
    const path = `dictionaries.${accent}`;
    result[accent] = nonEmpty(dictionaries[accent], path).map((item, i) =>
      parseFile(item, `${path}[${i}]`),
    );
  }
  return result;
}

function parseModel(input: unknown, path: string): CatalogModel {
  const model = object(input, path);
  const threaded = model['threadedRealTimeFactor'];
  return {
    id: text(model['id'], `${path}.id`),
    name: text(model['name'], `${path}.name`),
    task: oneOf(model['task'], ['recognition', 'synthesis'], `${path}.task`),
    languages: nonEmpty(model['languages'], `${path}.languages`).map((item, i) =>
      text(item, `${path}.languages[${i}]`),
    ),
    runtime: oneOf(model['runtime'], ['webgpu', 'wasm'], `${path}.runtime`),
    files: nonEmpty(model['files'], `${path}.files`).map((item, i) =>
      parseFile(item, `${path}.files[${i}]`),
    ),
    memoryMB: positive(model['memoryMB'], `${path}.memoryMB`),
    realTimeFactor: positive(model['realTimeFactor'], `${path}.realTimeFactor`),
    ...(threaded === undefined
      ? {}
      : { threadedRealTimeFactor: positive(threaded, `${path}.threadedRealTimeFactor`) }),
    license: text(model['license'], `${path}.license`),
    ...(model['voices'] === undefined
      ? {}
      : {
          voices: nonEmpty(model['voices'], `${path}.voices`).map((item, i) =>
            parseVoice(item, `${path}.voices[${i}]`),
          ),
        }),
  };
}

function parseVoice(input: unknown, path: string): CatalogVoice {
  const voice = object(input, path);
  return {
    id: text(voice['id'], `${path}.id`),
    name: text(voice['name'], `${path}.name`),
    language: text(voice['language'], `${path}.language`),
    file: parseFile(voice['file'], `${path}.file`),
  };
}

function parseFile(input: unknown, path: string): CatalogFile {
  const file = object(input, path);
  const sha256 = text(file['sha256'], `${path}.sha256`).toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sha256)) fail(`${path}.sha256`, 'must be 64 hexadecimal digits');
  return {
    url: text(file['url'], `${path}.url`),
    bytes: positive(file['bytes'], `${path}.bytes`),
    sha256,
  };
}

function fail(path: string, problem: string): never {
  throw new VoiceError('invalid-catalog', `Invalid catalog: ${path} ${problem}`);
}

function object(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    fail(path, 'must be an object');
  }
  return value as Record<string, unknown>;
}

function array(value: unknown, path: string): unknown[] {
  return Array.isArray(value) ? value : fail(path, 'must be a list');
}

function nonEmpty(value: unknown, path: string): unknown[] {
  const items = array(value, path);
  return items.length > 0 ? items : fail(path, 'must not be empty');
}

function text(value: unknown, path: string): string {
  return typeof value === 'string' && value !== '' ? value : fail(path, 'must be a non-empty text');
}

function positive(value: unknown, path: string): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
    ? value
    : fail(path, 'must be a positive number');
}

function oneOf<T extends string>(value: unknown, allowed: readonly T[], path: string): T {
  return allowed.find((item) => item === value) ?? fail(path, `must be ${allowed.join(' or ')}`);
}
