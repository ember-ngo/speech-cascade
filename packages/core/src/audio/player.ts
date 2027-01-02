import { VoiceError, cancelled } from '../errors.js';

/** Browsers hold audio back until the user interacts with the page, without reporting it. */
const startMs = 1000;

export interface Player {
  play(
    audio: Float32Array,
    sampleRate: number,
    volume: number,
    signal: AbortSignal,
    /** Called as the sound begins. */
    onStart?: () => void,
  ): Promise<void>;
  close(): void;
}

export function createPlayer(): Player {
  const context = new AudioContext();
  return {
    async play(audio, sampleRate, volume, signal, onStart) {
      if (context.state !== 'running') {
        // This promise stays open while the browser holds audio back.
        await Promise.race([context.resume(), new Promise((done) => setTimeout(done, startMs))]);
      }
      if (signal.aborted) throw cancelled();
      if (context.state !== 'running') {
        throw new VoiceError(
          'needs-user-gesture',
          'The browser allows speech only after the user has clicked or tapped the page',
        );
      }
      const buffer = context.createBuffer(1, audio.length, sampleRate);
      buffer.copyToChannel(audio as Float32Array<ArrayBuffer>, 0);
      const source = context.createBufferSource();
      const gain = context.createGain();
      gain.gain.value = volume;
      source.buffer = buffer;
      source.connect(gain).connect(context.destination);
      await new Promise<void>((resolve, reject) => {
        const abort = (): void => {
          source.stop();
          reject(cancelled());
        };
        signal.addEventListener('abort', abort, { once: true });
        source.onended = () => {
          signal.removeEventListener('abort', abort);
          gain.disconnect();
          resolve();
        };
        source.start();
        onStart?.();
      });
    },
    close: () => void context.close().catch(() => undefined),
  };
}
