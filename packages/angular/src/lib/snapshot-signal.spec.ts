import { EnvironmentInjector, createEnvironmentInjector } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { createVoice } from '@ember.ngo/speech-cascade';

import { snapshotSignal } from './snapshot-signal';

describe('snapshotSignal', () => {
  it('follows the source until its owner is destroyed', () => {
    const voice = createVoice({ storage: null });
    const injector = createEnvironmentInjector([], TestBed.inject(EnvironmentInjector));
    const snapshot = injector.runInContext(() => snapshotSignal(voice));

    voice.setThinking(true);
    expect(snapshot().state).toBe('thinking');

    injector.destroy();
    voice.setThinking(false);
    expect(snapshot().state).toBe('thinking');
  });
});
