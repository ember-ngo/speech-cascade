import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { Question } from '@ember.ngo/speech-cascade';

import { injectVoiceTexts } from '../texts';

/** Shows what the voice needs the user to agree to, and passes the answer on. */
@Component({
  selector: 'sc-voice-question',
  templateUrl: './voice-question.html',
  styleUrls: ['../controls.css', './voice-question.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VoiceQuestion {
  /** From the voice's snapshot. */
  readonly question = input.required<Question>();

  protected readonly texts = injectVoiceTexts();

  protected policy(question: Question): string | undefined {
    if (question.kind !== 'off-device') return undefined;
    const { dataLocation } = question.backend;
    return dataLocation.kind === 'on-device' ? undefined : dataLocation.privacyUrl;
  }
}
