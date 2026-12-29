export type VoiceErrorCode =
  /** No backend can be used. The candidates in the snapshot say why. */
  | 'unavailable'
  | 'microphone-denied'
  | 'no-microphone'
  /** The browser only allows sound after the user has interacted with the page. */
  | 'needs-user-gesture'
  /** Backends throw this to hand over to the next one in the list. */
  | 'backend-failed'
  /** Stopped on request. Never reported as an error in the snapshot. */
  | 'cancelled'
  | 'setting-locked'
  | 'invalid-config'
  | 'invalid-catalog';

export class VoiceError extends Error {
  readonly code: VoiceErrorCode;

  constructor(code: VoiceErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'VoiceError';
    this.code = code;
  }
}

export function cancelled(): VoiceError {
  return new VoiceError('cancelled', 'Cancelled');
}

export function isCancelled(error: unknown): boolean {
  return error instanceof VoiceError && error.code === 'cancelled';
}

export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
