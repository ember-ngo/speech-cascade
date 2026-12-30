import type { CatalogFile } from '../catalog.js';
import type { SpeechTask } from '../types.js';

export interface LoadMessage {
  type: 'load';
  task: SpeechTask;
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

export interface SynthesizeMessage {
  type: 'synthesize';
  id: number;
  phonemes: string;
  /** The address of the voice's file, which must be among the loaded files. */
  voice: string;
  speed: number;
}

export type RunMessage = TranscribeMessage | SynthesizeMessage;
export type ToWorker = LoadMessage | RunMessage;

export type FromWorker =
  | { type: 'started' }
  | { type: 'progress'; fraction: number }
  | { type: 'loaded' }
  /** A transcript, or mono audio at 24 kHz. */
  | { type: 'result'; id: number; value: string | Float32Array }
  /** Without an id, loading failed. */
  | { type: 'error'; id?: number; message: string };
