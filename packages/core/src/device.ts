import type { DeviceInfo, WasmThreads } from './types.js';

const MB = 1024 * 1024;

interface GpuAdapter {
  limits: { maxBufferSize: number };
  features: { has(name: string): boolean };
  /** Older browsers report it here, and newer ones in `info`. */
  isFallbackAdapter?: boolean;
  info?: { isFallbackAdapter?: boolean };
}

interface DeviceNavigator {
  gpu?: { requestAdapter(): Promise<GpuAdapter | null> };
  deviceMemory?: number;
  hardwareConcurrency?: number;
}

/** Looks at what the browser offers. Downloads nothing, and is safe to call on a server. */
export async function detectDevice(threads: 'auto' | 'single' = 'auto'): Promise<DeviceInfo> {
  const nav: DeviceNavigator = typeof navigator === 'undefined' ? {} : navigator;
  return {
    webgpu: await detectWebGpu(nav),
    wasm: typeof WebAssembly !== 'undefined',
    wasmThreads: detectThreads(nav, threads),
    ...(nav.deviceMemory ? { systemMemoryMB: nav.deviceMemory * 1024 } : {}),
  };
}

async function detectWebGpu(nav: DeviceNavigator): Promise<DeviceInfo['webgpu']> {
  try {
    const adapter = await nav.gpu?.requestAdapter();
    // A fallback adapter runs on the processor, where WASM is faster.
    if (!adapter || adapter.isFallbackAdapter || adapter.info?.isFallbackAdapter) return null;
    return {
      maxBufferMB: Math.floor(adapter.limits.maxBufferSize / MB),
      shaderF16: adapter.features.has('shader-f16'),
    };
  } catch {
    return null;
  }
}

function detectThreads(nav: DeviceNavigator, threads: 'auto' | 'single'): WasmThreads {
  if (threads === 'single') return { count: 1, reason: 'turned-off' };
  // Pages without the isolation headers also hide SharedArrayBuffer, so check isolation first.
  if (globalThis.crossOriginIsolated === false) return { count: 1, reason: 'page-not-isolated' };
  if (!globalThis.crossOriginIsolated || typeof SharedArrayBuffer === 'undefined') {
    return { count: 1, reason: 'not-supported' };
  }
  return { count: Math.max(1, nav.hardwareConcurrency ?? 1), reason: 'enabled' };
}
