import { afterEach, expect, test, vi } from 'vitest';

import { detectDevice } from '../src/index.js';

afterEach(() => vi.unstubAllGlobals());

test('survives an environment with no browser features', async () => {
  vi.stubGlobal('navigator', undefined);
  expect(await detectDevice()).toMatchObject({ webgpu: null, wasmThreads: { count: 1 } });
});

test('explains why WASM has one thread', async () => {
  vi.stubGlobal('navigator', { hardwareConcurrency: 8 });
  vi.stubGlobal('crossOriginIsolated', false);
  expect((await detectDevice()).wasmThreads.reason).toBe('page-not-isolated');
  vi.stubGlobal('crossOriginIsolated', true);
  expect((await detectDevice()).wasmThreads).toEqual({ count: 8, reason: 'enabled' });
  expect((await detectDevice('single')).wasmThreads).toEqual({ count: 1, reason: 'turned-off' });
});

test('treats a failing or missing GPU adapter as no WebGPU', async () => {
  vi.stubGlobal('navigator', { gpu: { requestAdapter: () => Promise.reject(new Error('lost')) } });
  expect((await detectDevice()).webgpu).toBeNull();
  vi.stubGlobal('navigator', { gpu: { requestAdapter: () => Promise.resolve(null) } });
  expect((await detectDevice()).webgpu).toBeNull();
});
