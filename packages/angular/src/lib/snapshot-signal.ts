import { DestroyRef, type Signal, assertInInjectionContext, inject, signal } from '@angular/core';
import type { Subscribable } from '@ember.ngo/speech-cascade';

/**
 * Follows a voice or a conversation as a signal, until the surrounding component is destroyed.
 * Call it where `inject()` works, such as in a field initializer.
 */
export function snapshotSignal<T>(source: Subscribable<T>): Signal<T> {
  assertInInjectionContext(snapshotSignal);
  const current = signal(source.snapshot);
  inject(DestroyRef).onDestroy(source.subscribe((snapshot) => current.set(snapshot)));
  return current.asReadonly();
}
