import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  input,
  isDevMode,
  signal,
  untracked,
} from '@angular/core';
import type { ListeningMode, SettingName, Voice } from '@ember.ngo/speech-cascade';

import { BackendList } from '../backend-list/backend-list';
import { followVoice } from '../follow';
import { injectVoiceTexts } from '../texts';

/**
 * The settings panel, for use anywhere in a page. It does not show the voice's questions, so use
 * `sc-voice-dialog`, or put an `sc-voice-question` beside it.
 */
@Component({
  selector: 'sc-voice-settings',
  imports: [BackendList],
  templateUrl: './voice-settings.html',
  styleUrls: ['../controls.css', './voice-settings.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VoiceSettings {
  readonly voice = input.required<Voice>();
  /**
   * Turns WASM threads on or off for the page, typically by reloading it with other headers. The
   * choice is also saved as `settings.fasterMode`. Without this, users are not offered the mode.
   */
  readonly fasterMode = input<(enable: boolean) => void>();
  /** Documentation about the faster mode. */
  readonly fasterModeHelpUrl = input<string>();

  protected readonly texts = injectVoiceTexts();
  protected readonly snapshot = followVoice(this.voice);
  protected readonly tasks = computed(() => {
    const snapshot = this.snapshot();
    return (['recognition', 'synthesis'] as const).filter((task) => snapshot?.[task].length);
  });
  protected readonly modes = computed(() => {
    const all: { id: ListeningMode; label: string }[] = [
      { id: 'pause-while-speaking', label: this.texts.pauseWhileSpeaking },
      { id: 'push-to-talk', label: this.texts.pushToTalk },
    ];
    const allowed = all.filter(({ id }) => this.voice().allowedListeningModes.includes(id));
    return allowed.length > 1 && !this.isLocked('listeningMode') ? allowed : [];
  });

  private readonly exact = signal(false);
  protected readonly gpuChoice = computed(() => {
    const amount = this.snapshot()?.settings.gpuMemoryMB;
    const preset = this.texts.gpuPresets.some(({ megabytes }) => megabytes === amount);
    if (this.exact() || (amount !== undefined && !preset)) return 'exact';
    return amount === undefined ? '' : String(amount);
  });

  /** Offered when single-threaded WASM is in use, or was ruled out for being too slow. */
  protected readonly faster = computed<'offer' | 'developer' | 'on' | null>(() => {
    const snapshot = this.snapshot();
    const reason = snapshot?.device?.wasmThreads.reason;
    if (!snapshot || this.isLocked('fasterMode')) return null;
    if (reason === 'enabled') {
      return this.fasterMode() && snapshot.settings.fasterMode ? 'on' : null;
    }
    const slowed = [...snapshot.recognition, ...snapshot.synthesis].some(
      ({ backend, verdict }) =>
        backend.usesWasmThreads &&
        (snapshot.active[backend.task] === backend.id ||
          (verdict.status === 'unavailable' && verdict.reason.code === 'too-slow')),
    );
    if (reason !== 'page-not-isolated' || !slowed) return null;
    if (this.fasterMode()) return 'offer';
    return isDevMode() ? 'developer' : null;
  });

  constructor() {
    effect(() => {
      const voice = this.voice();
      untracked(() => voice.check().catch(() => undefined));
    });
  }

  protected isLocked(name: SettingName): boolean {
    return this.voice().lockedSettings.includes(name);
  }

  protected setMode(listeningMode: ListeningMode): void {
    this.voice().updateSettings({ listeningMode });
  }

  protected setMaxDownload(megabytes: number): void {
    this.voice().updateSettings({ maxDownloadMB: megabytes > 0 ? megabytes : undefined });
  }

  protected chooseGpu(choice: string): void {
    this.exact.set(choice === 'exact');
    if (choice !== 'exact') this.setGpu(Number(choice));
  }

  protected setGpu(megabytes: number): void {
    this.voice().updateSettings({ gpuMemoryMB: megabytes > 0 ? megabytes : undefined });
  }

  protected setFasterMode(enable: boolean): void {
    this.voice().updateSettings({ fasterMode: enable });
    this.fasterMode()?.(enable);
  }
}
