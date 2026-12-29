import { VoiceError, cancelled } from '../errors.js';

/** Passes the microphone's samples on in frames of about 20 ms. */
const recorderCode = `
registerProcessor('speech-cascade-recorder', class extends AudioWorkletProcessor {
  frame = new Float32Array(1024);
  length = 0;
  process([input]) {
    const channel = input[0];
    if (channel) {
      this.frame.set(channel, this.length);
      this.length += channel.length;
      if (this.length === this.frame.length) {
        this.port.postMessage(this.frame);
        this.length = 0;
      }
    }
    return true;
  }
});`;

export interface Microphone {
  sampleRate: number;
  close(): void;
}

export async function openMicrophone(
  onFrame: (frame: Float32Array, sampleRate: number) => void,
  signal: AbortSignal,
): Promise<Microphone> {
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'NotAllowedError') {
      throw new VoiceError('microphone-denied', 'The browser is blocking the microphone');
    }
    throw new VoiceError('no-microphone', 'No working microphone was found', { cause: error });
  }
  const context = new AudioContext();
  const close = (): void => {
    signal.removeEventListener('abort', close);
    for (const track of stream.getTracks()) track.stop();
    if (context.state !== 'closed') context.close().catch(() => undefined);
  };
  signal.addEventListener('abort', close);
  const url = URL.createObjectURL(new Blob([recorderCode], { type: 'text/javascript' }));
  try {
    if (signal.aborted) throw cancelled();
    await context.audioWorklet.addModule(url);
    if (signal.aborted) throw cancelled();
    const recorder = new AudioWorkletNode(context, 'speech-cascade-recorder', {
      numberOfOutputs: 0,
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    recorder.port.onmessage = ({ data }: MessageEvent<Float32Array>) =>
      onFrame(data, context.sampleRate);
    context.createMediaStreamSource(stream).connect(recorder);
    await context.resume();
    return { sampleRate: context.sampleRate, close };
  } catch (error) {
    close();
    throw error;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Joins frames, skipping the first `fromMs`, and converts them to 16 kHz. */
export async function to16kHz(
  frames: readonly Float32Array[],
  sampleRate: number,
  fromMs: number,
): Promise<Float32Array> {
  const all = new Float32Array(frames.reduce((sum, frame) => sum + frame.length, 0));
  let offset = 0;
  for (const frame of frames) {
    all.set(frame, offset);
    offset += frame.length;
  }
  const samples = all.subarray(Math.floor((fromMs / 1000) * sampleRate));
  const target = 16_000;
  const context = new OfflineAudioContext(
    1,
    Math.max(1, Math.ceil((samples.length * target) / sampleRate)),
    target,
  );
  const buffer = context.createBuffer(1, Math.max(1, samples.length), sampleRate);
  buffer.copyToChannel(samples, 0);
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.connect(context.destination);
  source.start();
  return (await context.startRendering()).getChannelData(0);
}
