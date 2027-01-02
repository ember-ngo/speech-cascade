import { expect, test } from 'vitest';

import { estimateModel, parseCatalog, type DeviceInfo } from '../src/index.js';

const model = {
  id: 'small-en',
  name: 'Small English',
  task: 'recognition',
  languages: ['en'],
  runtime: 'wasm',
  files: [
    { url: 'https://example.com/a.onnx', bytes: 3 * 1024 * 1024, sha256: 'A'.repeat(64) },
    { url: 'https://example.com/b.json', bytes: 1024 * 1024, sha256: 'b'.repeat(64) },
  ],
  memoryMB: 200,
  realTimeFactor: 0.8,
  threadedRealTimeFactor: 0.3,
  license: 'MIT',
};
const catalog = (change: object = {}) => ({ version: 1, models: [{ ...model, ...change }] });

test('accepts a valid catalog and normalizes hashes', () => {
  expect(parseCatalog(catalog()).models[0]?.files[0]?.sha256).toBe('a'.repeat(64));
});

test('accepts dictionaries of its own, for one accent or both', () => {
  expect(parseCatalog(catalog())).not.toHaveProperty('dictionaries');
  const dictionaries = { 'en-GB': [model.files[1]] };
  expect(parseCatalog({ ...catalog(), dictionaries }).dictionaries).toEqual(dictionaries);
  expect(() => parseCatalog({ ...catalog(), dictionaries: { 'en-US': [] } })).toThrow(
    'dictionaries.en-US must not be empty',
  );
});

test.each([
  [null, 'catalog must be an object'],
  [{ version: 2, models: [] }, 'version must be 1'],
  [catalog({ task: 'singing' }), 'models[0].task must be recognition or synthesis'],
  [catalog({ files: [] }), 'models[0].files must not be empty'],
  [
    catalog({ files: [{ url: 'x', bytes: 1, sha256: 'abc' }] }),
    'models[0].files[0].sha256 must be 64',
  ],
  [catalog({ memoryMB: -1 }), 'models[0].memoryMB must be a positive number'],
  [{ version: 1, models: [model, model] }, 'more than once'],
])('rejects an invalid catalog, naming the problem (%#)', (input, message) => {
  expect(() => parseCatalog(input)).toThrow(message);
});

test('estimates from the catalog, using the threaded speed when threads are available', () => {
  const entry = parseCatalog(catalog()).models[0]!;
  const device = (count: number): DeviceInfo => ({
    webgpu: null,
    wasm: true,
    wasmThreads: { count, reason: 'enabled' },
  });
  expect(estimateModel(entry, device(1))).toMatchObject({
    downloadMB: 4,
    memoryPool: 'system',
    realTimeFactor: 0.8,
  });
  expect(estimateModel(entry, device(4)).realTimeFactor).toBe(0.3);
});
