import { expect, test } from 'vitest';

import { checkBackends, deduct, isUsable, memoryBudget } from '../src/selection.js';
import type { DeviceInfo, Estimate, RecognitionBackend, Verdict } from '../src/types.js';

const device: DeviceInfo = {
  webgpu: null,
  wasm: true,
  wasmThreads: { count: 1, reason: 'enabled' },
};
const limits = { maxDownloadMB: 500, maxRealTimeFactor: 1 };
const estimate: Estimate = {
  downloadMB: 100,
  memoryMB: 1000,
  memoryPool: 'gpu',
  realTimeFactor: 0.5,
  source: 'estimated',
};

function backend(id: string, check: () => Promise<Verdict>): RecognitionBackend {
  return {
    id,
    task: 'recognition',
    name: id,
    dataLocation: { kind: 'on-device' },
    options: [],
    check,
    load: () => Promise.reject(new Error('not used')),
  };
}

async function check(change: Partial<Estimate>, extra: object = {}, overrides: string[] = []) {
  const verdict: Verdict = {
    status: 'available',
    needsDownload: true,
    estimate: { ...estimate, ...change },
    ...extra,
  };
  const [candidate] = await checkBackends(
    [backend('a', async () => verdict)],
    { language: 'en', device },
    { limits, budget: { gpu: 2000 }, overrides },
  );
  return candidate!;
}

test('passes an estimate within the limits', async () => {
  expect(isUsable(await check({}))).toBe(true);
});

test.each([
  [{ downloadMB: 501 }, { code: 'too-large', downloadMB: 501, limitMB: 500 }],
  [{ memoryMB: 2001 }, { code: 'not-enough-memory', memoryMB: 2001, availableMB: 2000 }],
  [{ realTimeFactor: 1.5 }, { code: 'too-slow', realTimeFactor: 1.5, limit: 1 }],
])('gives the reason for a failed estimate (%#)', async (change, reason) => {
  const candidate = await check(change);
  expect(candidate.verdict).toMatchObject({ status: 'unavailable', reason });
  expect(isUsable(candidate)).toBe(false);
  expect(isUsable(await check(change, {}, ['a']))).toBe(true);
});

test('ignores the download size once the model is downloaded', async () => {
  expect(isUsable(await check({ downloadMB: 9999 }, { needsDownload: false }))).toBe(true);
});

test('does not fail a backend when the memory is unknown', async () => {
  expect(isUsable(await check({ memoryPool: 'system', memoryMB: 99999 }))).toBe(true);
});

test('a missing feature or a crashing check cannot be overridden', async () => {
  const candidates = await checkBackends(
    [
      backend('a', async () => ({
        status: 'unavailable',
        reason: { code: 'not-supported', feature: 'webgpu' },
      })),
      backend('b', () => Promise.reject(new Error('boom'))),
    ],
    { language: 'en', device },
    { limits, budget: {}, overrides: ['a', 'b'] },
  );
  expect(candidates.map(isUsable)).toEqual([false, false]);
  expect(candidates[1]?.verdict).toMatchObject({ reason: { code: 'failed', message: 'boom' } });
});

test('takes the app reserve and the first model off the GPU budget', () => {
  const known = { ...device, systemMemoryMB: 8192 };
  expect(memoryBudget(known, { reserveGpuMemoryMB: 1024 })).toEqual({ gpu: 3072, system: 8192 });
  expect(memoryBudget(device, { reserveGpuMemoryMB: 1024 })).toEqual({});
  const exact = memoryBudget(device, { gpuMemoryMB: 6000, reserveGpuMemoryMB: 1000 });
  expect(deduct(exact, estimate)).toEqual({ gpu: 4000 });
  expect(deduct(exact, { ...estimate, memoryPool: 'system' })).toEqual({ gpu: 5000 });
});
