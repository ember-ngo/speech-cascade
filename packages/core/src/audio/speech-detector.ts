/** How far above the background noise speech has to be. */
const ratio = 3;
/** Quieter than this is silence, however quiet the room is. */
const quietest = 0.006;
const startMs = 60;
const endMs = 900;

/**
 * Finds the start and end of speech from its loudness. It adapts to steady background noise, but
 * takes any other loud sound for speech.
 */
export class SpeechDetector {
  /** When speech began, in milliseconds from the start, or undefined before that. */
  startedAt: number | undefined;
  /** True after a pause long enough to end the utterance. */
  ended = false;
  private elapsed = 0;
  private loud = 0;
  private silent = 0;
  private noise: number | undefined;

  push(frame: Float32Array, sampleRate: number): void {
    const duration = (frame.length / sampleRate) * 1000;
    let sum = 0;
    for (const sample of frame) sum += sample * sample;
    const level = Math.sqrt(sum / frame.length);

    // Follow the noise down at once and up slowly, so that speech hardly raises it.
    this.noise ??= Math.min(level, quietest);
    this.noise = level < this.noise ? level : this.noise * (1 + duration / 5000);

    if (level > Math.max(this.noise * ratio, quietest)) {
      this.loud += duration;
      this.silent = 0;
      if (this.loud >= startMs) this.startedAt ??= this.elapsed + duration - this.loud;
    } else {
      this.silent += duration;
      this.loud = 0;
      if (this.startedAt !== undefined && this.silent >= endMs) this.ended = true;
    }
    this.elapsed += duration;
  }
}
