export * from './catalog.js';
export * from './device.js';
export { VoiceError, type VoiceErrorCode } from './errors.js';
export {
  isOverridable,
  isUsable,
  type Candidate,
  type Limits,
  type MemoryBudget,
} from './selection.js';
export type { Subscribable } from './store.js';
export type * from './types.js';

/** The states a voice reports. `idle` means that no backend has been loaded yet. */
export const voiceStates: readonly [
  'idle',
  'downloading',
  'ready',
  'listening',
  'thinking',
  'speaking',
  'error',
] = ['idle', 'downloading', 'ready', 'listening', 'thinking', 'speaking', 'error'];

export type VoiceState = (typeof voiceStates)[number];
