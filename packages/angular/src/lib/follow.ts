import { type Signal, effect, signal, untracked } from '@angular/core';
import type { Voice, VoiceSnapshot } from '@ember.ngo/speech-cascade';

/** Follows the voice that an input holds, also when the input changes. */
export function followVoice(voice: Signal<Voice>): Signal<VoiceSnapshot | undefined> {
  const snapshot = signal<VoiceSnapshot | undefined>(undefined);
  effect((onCleanup) => {
    const current = voice();
    untracked(() => snapshot.set(current.snapshot));
    onCleanup(current.subscribe((next) => snapshot.set(next)));
  });
  return snapshot.asReadonly();
}
