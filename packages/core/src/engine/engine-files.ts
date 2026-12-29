import type { CatalogFile, CatalogModel } from '../catalog.js';

/** Must match the onnxruntime-web that Transformers.js brings. A test compares the hashes. */
const base = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.31.1/dist/';

/** The engine that runs the models. Only the larger build supports WebGPU. */
export const engineFiles: Record<CatalogModel['runtime'], { mjs: CatalogFile; wasm: CatalogFile }> =
  {
    webgpu: {
      mjs: {
        url: `${base}ort-wasm-simd-threaded.asyncify.mjs`,
        bytes: 53457,
        sha256: '59cf781530e1a16df2a291d78798e3ec1152467edaec402d6f9599d85047c302',
      },
      wasm: {
        url: `${base}ort-wasm-simd-threaded.asyncify.wasm`,
        bytes: 28747738,
        sha256: 'ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec',
      },
    },
    wasm: {
      mjs: {
        url: `${base}ort-wasm-simd-threaded.mjs`,
        bytes: 24738,
        sha256: '30ed0b5cd1182ede931fea448afb567d4dc705ec957af09f108a2be5f770dac3',
      },
      wasm: {
        url: `${base}ort-wasm-simd-threaded.wasm`,
        bytes: 14848852,
        sha256: '4b884c203b0fa48d057be3332c65513ff85aa3c5bddd6946acc0fab7ecda001d',
      },
    },
  };
