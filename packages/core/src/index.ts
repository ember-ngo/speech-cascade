/** The states the core reports, in the order a voice turn usually passes through them. */
export const voiceStates: readonly [
  'downloading',
  'ready',
  'listening',
  'thinking',
  'speaking',
  'error',
] = ['downloading', 'ready', 'listening', 'thinking', 'speaking', 'error'];

export type VoiceState = (typeof voiceStates)[number];
