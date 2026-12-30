import { LiveAnnouncer } from '@angular/cdk/a11y';
import { CdkDrag, CdkDragHandle, CdkDropList, type CdkDragDrop } from '@angular/cdk/drag-drop';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import {
  VoiceError,
  isOverridable,
  isUsable,
  type Candidate,
  type OptionValue,
  type SpeechTask,
  type Voice,
  type VoiceSnapshot,
} from '@ember.ngo/speech-cascade';

import { OptionControls } from '../option-controls/option-controls';
import { injectVoiceTexts } from '../texts';

interface Trial {
  id: string;
  cancel(): void;
}

/** The backends of one task: their order, state, options and a way to try each one. */
@Component({
  selector: 'sc-backend-list',
  imports: [CdkDrag, CdkDragHandle, CdkDropList, OptionControls],
  templateUrl: './backend-list.html',
  styleUrls: ['../controls.css', './backend-list.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class BackendList {
  readonly voice = input.required<Voice>();
  readonly snapshot = input.required<VoiceSnapshot>();
  readonly task = input.required<SpeechTask>();

  protected readonly texts = injectVoiceTexts();
  protected readonly isUsable = isUsable;
  protected readonly candidates = computed<Candidate[]>(() => this.snapshot()[this.task()]);
  protected readonly trial = signal<Trial | null>(null);
  protected readonly outcome = signal<{ id: string; text: string } | null>(null);
  protected readonly canReorder = computed(
    () => !this.isLocked('order') && this.candidates().length > 1,
  );

  private readonly announcer = inject(LiveAnnouncer);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.trial()?.cancel());
  }

  protected isLocked(name: 'order' | 'overrides' | 'options'): boolean {
    return this.voice().lockedSettings.includes(name);
  }

  protected isActive({ backend }: Candidate): boolean {
    return this.snapshot().active[this.task()] === backend.id;
  }

  protected canOverride({ verdict }: Candidate): boolean {
    return (
      verdict.status === 'unavailable' &&
      isOverridable(verdict.reason) &&
      !this.isLocked('overrides')
    );
  }

  protected canTry(candidate: Candidate): boolean {
    const { verdict } = candidate;
    return (
      isUsable(candidate) ||
      this.canOverride(candidate) ||
      (verdict.status === 'unavailable' &&
        (verdict.reason.code === 'failed' || verdict.reason.code === 'declined'))
    );
  }

  protected policy({ backend: { dataLocation } }: Candidate): string | undefined {
    return dataLocation.kind === 'on-device' ? undefined : dataLocation.privacyUrl;
  }

  protected optionsOf({ backend, verdict }: Candidate) {
    return verdict.options ?? backend.options;
  }

  protected drop({ previousIndex, currentIndex }: CdkDragDrop<unknown>): void {
    this.move(previousIndex, currentIndex);
  }

  /** Buttons keep the focus, so that a backend can be moved several places in a row. */
  protected step(from: number, to: number, button: 'up' | 'down'): void {
    this.move(from, to);
    afterNextRender(
      () => {
        const item = this.element.nativeElement.querySelectorAll('li')[to];
        const buttons = item?.querySelectorAll<HTMLButtonElement>('button[data-move]') ?? [];
        const same = [...buttons].find((item) => item.dataset['move'] === button);
        // At either end that button is disabled, so use the other one.
        (same?.disabled ? [...buttons].find((item) => !item.disabled) : same)?.focus();
      },
      { injector: this.injector },
    );
  }

  private move(from: number, to: number): void {
    if (from === to) return;
    const ids = this.candidates().map(({ backend }) => backend.id);
    const [id] = ids.splice(from, 1);
    ids.splice(to, 0, id!);
    const name = this.candidates()[from]!.backend.name;
    const { order } = this.snapshot().settings;
    this.voice().updateSettings({ order: { ...order, [this.task()]: ids } });
    void this.announcer.announce(this.texts.moved(name, to + 1, ids.length));
  }

  protected override({ backend }: Candidate, use: boolean): void {
    const others = this.snapshot().settings.overrides.filter((id) => id !== backend.id);
    this.voice().updateSettings({ overrides: use ? [...others, backend.id] : others });
  }

  protected setOption({ backend }: Candidate, id: string, value: OptionValue): void {
    const { options } = this.snapshot().settings;
    this.voice().updateSettings({
      options: { ...options, [backend.id]: { ...options[backend.id], [id]: value } },
    });
  }

  protected async try({ backend }: Candidate): Promise<void> {
    this.trial()?.cancel();
    this.outcome.set(null);
    const voice = this.voice();
    const running =
      backend.task === 'recognition'
        ? voice.tryListening(backend.id)
        : voice.trySpeaking(backend.id, this.texts.sample);
    const trial: Trial = { id: backend.id, cancel: () => running.cancel() };
    this.trial.set(trial);
    let text = '';
    try {
      const heard = await running.result;
      if (typeof heard === 'string') {
        text = heard ? this.texts.heard(heard) : this.texts.heardNothing;
      }
    } catch (error) {
      text = this.explain(error);
    }
    if (this.trial() !== trial) return;
    this.trial.set(null);
    if (text) this.outcome.set({ id: backend.id, text });
  }

  private explain(error: unknown): string {
    if (!(error instanceof VoiceError)) return String(error);
    if (error.code === 'cancelled') return '';
    return error.code === 'microphone-denied' ? this.texts.microphoneBlocked : error.message;
  }
}
