/**
 * Some GPUs compute wrong results without an error: invalid numbers, huge spikes, or a murmur far
 * below the level of speech. Give it a short word, whose level is known: on a working device, the
 * eight default voices have an RMS level of 0.056 to 0.113. On an AMD Radeon 890M with WebGPU, the
 * broken ones have 0.002 to 0.020, often with an ordinary peak.
 */
export function isPlausible(audio: Float32Array): boolean {
  let peak = 0;
  let energy = 0;
  for (const sample of audio) {
    if (!Number.isFinite(sample)) return false;
    peak = Math.max(peak, Math.abs(sample));
    energy += sample * sample;
  }
  return peak < 2 && Math.sqrt(energy / audio.length) > 0.03;
}
