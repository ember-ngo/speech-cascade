import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  input,
  viewChild,
} from '@angular/core';
import type { Voice } from '@ember.ngo/speech-cascade';

import { followVoice } from '../follow';
import { injectVoiceTexts } from '../texts';
import { VoiceQuestion } from '../voice-question/voice-question';
import { VoiceSettings } from '../voice-settings/voice-settings';

/**
 * Everything the voice needs to show, in one dialog. It opens by itself for a question or the
 * one-time setup, and when the app calls `voice.openSettings()`. Put it anywhere, once.
 */
@Component({
  selector: 'sc-voice-dialog',
  imports: [VoiceQuestion, VoiceSettings],
  templateUrl: './voice-dialog.html',
  styleUrls: ['../controls.css', './voice-dialog.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VoiceDialog {
  readonly voice = input.required<Voice>();
  /** See `VoiceSettings.fasterMode`. */
  readonly fasterMode = input<(enable: boolean) => void>();
  /** See `VoiceSettings.fasterModeHelpUrl`. */
  readonly fasterModeHelpUrl = input<string>();

  protected readonly texts = injectVoiceTexts();
  protected readonly snapshot = followVoice(this.voice);
  protected readonly question = computed(() => this.snapshot()?.question ?? null);
  protected readonly settingsOpen = computed(() => this.snapshot()?.settingsOpen ?? false);
  protected readonly label = computed(() => {
    const question = this.question();
    return question ? this.texts.questionTitle(question) : this.texts.title;
  });
  protected readonly inSetup = computed(
    () => this.voice().needsSetup && !this.snapshot()?.settings.setupDone,
  );

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  constructor() {
    effect(() => {
      const open = this.question() !== null || this.settingsOpen();
      const dialog = this.dialog().nativeElement;
      if (open && !dialog.open) dialog.showModal();
      if (!open && dialog.open) dialog.close();
    });
  }

  protected finish(): void {
    if (this.inSetup()) this.voice().completeSetup();
    else this.voice().closeSettings();
  }

  /** Escape says no to a question, and otherwise leaves the settings. */
  protected cancel(event: Event): void {
    event.preventDefault();
    const question = this.question();
    if (question) question.answer(false);
    else this.voice().closeSettings();
  }
}
