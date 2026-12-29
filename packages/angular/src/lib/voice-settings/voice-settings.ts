import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { voiceStates, type VoiceState } from '@speech-cascade/core';

/** Placeholder for the setup and settings panel. For now it only lists the core's states. */
@Component({
  selector: 'sc-voice-settings',
  templateUrl: './voice-settings.html',
  styleUrl: './voice-settings.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VoiceSettings {
  readonly state = input<VoiceState>('ready');

  protected readonly states = voiceStates;
}
