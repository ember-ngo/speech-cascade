import { Component, computed } from '@angular/core';
import { VoiceDialog, snapshotSignal } from '@speech-cascade/angular';
import { createConversation, createVoice } from '@speech-cascade/core';
import {
  browserDefaultRecognition,
  browserLocalVoices,
  browserOnDeviceRecognition,
  browserRemoteVoices,
} from '@speech-cascade/core/browser';
import { kokoroBackends } from '@speech-cascade/core/kokoro';
import { whisperBackends } from '@speech-cascade/core/whisper';

@Component({
  selector: 'demo-root',
  imports: [VoiceDialog],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  protected readonly voice = createVoice({
    // The browser's default recognition may send the voice to a server, so it comes last.
    recognition: [browserOnDeviceRecognition(), ...whisperBackends(), browserDefaultRecognition()],
    synthesis: [
      browserLocalVoices(),
      // This package contains GPL-3.0 code. Read the license note in the core's README before you
      // copy this line into your own app.
      ...kokoroBackends({ phonemizer: () => import('phonemizer') }),
      browserRemoteVoices(),
    ],
  });
  private readonly conversation = createConversation(this.voice, {
    respond: (text) => `You said: ${text}`,
  });

  protected readonly state = snapshotSignal(this.voice);
  protected readonly talk = snapshotSignal(this.conversation);
  protected readonly pushToTalk = computed(() => this.state().listeningMode === 'push-to-talk');
  protected start(): void {
    this.conversation.start();
  }

  protected release(): void {
    this.conversation.release();
  }

  protected interrupt(): void {
    this.conversation.interrupt();
  }

  protected stop(): void {
    this.conversation.stop();
  }
}
