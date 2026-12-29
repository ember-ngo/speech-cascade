import { Component, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { VoiceSettings } from '@speech-cascade/angular';
import type { VoiceState } from '@speech-cascade/core';

@Component({
  selector: 'demo-root',
  imports: [RouterOutlet, VoiceSettings],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly state = signal<VoiceState>('ready');
}
