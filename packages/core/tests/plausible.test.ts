import { expect, test } from 'vitest';

import { isPlausible } from '../src/engine/plausible.js';

const tone = (level: number) =>
  Float32Array.from({ length: 24_000 }, (_, i) => level * Math.SQRT2 * Math.sin(i / 20));

test('accepts speech, and refuses what broken GPUs make of it', () => {
  // The quietest and loudest of the default voices.
  expect(isPlausible(tone(0.056))).toBe(true);
  expect(isPlausible(tone(0.113))).toBe(true);
  // A murmur, as the Radeon 890M makes it, with and without an ordinary peak.
  expect(isPlausible(tone(0.004))).toBe(false);
  const murmur = tone(0.015);
  murmur[100] = 0.5;
  expect(isPlausible(murmur)).toBe(false);
  const spike = tone(0.06);
  spike[100] = 235;
  expect(isPlausible(spike)).toBe(false);
  const invalid = tone(0.06);
  invalid[100] = NaN;
  expect(isPlausible(invalid)).toBe(false);
  expect(isPlausible(new Float32Array(0))).toBe(false);
});
