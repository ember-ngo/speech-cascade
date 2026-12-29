import { DecimalPipe } from '@angular/common';
import { Component, computed, signal } from '@angular/core';
import { snapshotSignal } from '@speech-cascade/angular';
import { createConversation, createVoice, type ListeningMode } from '@speech-cascade/core';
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
  imports: [DecimalPipe],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  private readonly voice = createVoice({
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
  protected readonly backends = computed(() => [
    {
      title: 'Listening',
      candidates: this.state().recognition,
      active: this.state().active.recognition,
    },
    {
      title: 'Speaking',
      candidates: this.state().synthesis,
      active: this.state().active.synthesis,
    },
  ]);
  protected readonly checkFailed = signal(false);

  constructor() {
    this.voice.check().catch(() => this.checkFailed.set(true));
  }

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

  protected setMode(pushToTalk: boolean): void {
    const listeningMode: ListeningMode = pushToTalk ? 'push-to-talk' : 'pause-while-speaking';
    this.conversation.stop();
    this.voice.updateSettings({ listeningMode });
  }
}
