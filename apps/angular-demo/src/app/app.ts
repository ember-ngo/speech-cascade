import { Component, computed } from '@angular/core';
import { VoiceDialog, snapshotSignal } from '@ember.ngo/speech-cascade-angular';
import { createConversation, createVoice } from '@ember.ngo/speech-cascade';
import {
  browserDefaultRecognition,
  browserLocalVoices,
  browserOnDeviceRecognition,
  browserRemoteVoices,
} from '@ember.ngo/speech-cascade/browser';
import { defaultCatalog, kokoroBackends, kokoroWebGpu } from '@ember.ngo/speech-cascade/kokoro';
import { whisperBackends } from '@ember.ngo/speech-cascade/whisper';

// Opening the demo with ?kokoro-webgpu adds the WebGPU model, which some GPUs cannot run properly.
const catalog = new URLSearchParams(location.search).has('kokoro-webgpu')
  ? { ...defaultCatalog, models: [kokoroWebGpu, ...defaultCatalog.models] }
  : defaultCatalog;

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
    synthesis: [browserLocalVoices(), ...kokoroBackends({ catalog }), browserRemoteVoices()],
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
