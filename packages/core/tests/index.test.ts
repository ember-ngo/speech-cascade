import { expect, test } from 'vitest';

import { voiceStates } from '../src/index.js';

test('lists each voice state once', () => {
  expect(new Set(voiceStates).size).toBe(voiceStates.length);
});
