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
