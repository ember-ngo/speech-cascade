import type { CatalogFile } from '../catalog.js';

export interface LoadMessage {
  type: 'load';
  runtime: 'webgpu' | 'wasm';
  files: CatalogFile[];
  engine: { mjs: CatalogFile; wasm: CatalogFile };
  threads: number;
}

export interface TranscribeMessage {
  type: 'transcribe';
  id: number;
  /** Mono, 16 kHz. */
  audio: Float32Array;
  language: string;
}

export type ToWorker = LoadMessage | TranscribeMessage;

export type FromWorker =
  | { type: 'started' }
  | { type: 'progress'; fraction: number }
  | { type: 'loaded' }
  | { type: 'text'; id: number; text: string }
  /** Without an id, loading failed. */
  | { type: 'error'; id?: number; message: string };
