import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { createConversation, createVoice, type ConversationConfig } from '../src/index.js';
import { fakeRecognition, fakeSynthesis } from './fakes.js';

beforeEach(() =>
  vi.stubGlobal('navigator', { permissions: { query: async () => ({ state: 'granted' }) } }),
);
afterEach(() => vi.unstubAllGlobals());

function setup(
  respond: ConversationConfig['respond'],
  mode: 'push-to-talk' | 'pause-while-speaking' = 'pause-while-speaking',
) {
  const mic = fakeRecognition('mic');
  const speaker = fakeSynthesis('speaker', { manual: true });
  const voice = createVoice({
    recognition: [mic],
    synthesis: [speaker],
    listening: { default: mode },
    storage: null,
  });
  return { mic, speaker, voice, conversation: createConversation(voice, { respond }) };
}
const listens = (mic: { listens: number }, count: number) =>
  vi.waitFor(() => expect(mic.listens).toBe(count));

test('takes turns, thinking in between, until stopped', async () => {
  let answer: (text: string) => void = () => undefined;
  const { mic, speaker, voice, conversation } = setup(
    () => new Promise((resolve) => (answer = resolve)),
  );
  conversation.start();
  await listens(mic, 1);
  mic.hear('hello');
  await vi.waitFor(() => expect(voice.snapshot.state).toBe('thinking'));
  answer('Hi there.');
  await vi.waitFor(() => expect(voice.snapshot.state).toBe('speaking'));
  speaker.finish();
  await listens(mic, 2);
  expect(conversation.snapshot).toEqual({
    active: true,
    messages: [
      { role: 'user', text: 'hello' },
      { role: 'assistant', text: 'Hi there.' },
    ],
  });
  conversation.stop();
  expect(conversation.snapshot.active).toBe(false);
  expect(voice.snapshot.state).toBe('ready');
});

test('speaks a streamed reply sentence by sentence, and interrupting resumes listening', async () => {
  let closed = false;
  const { mic, speaker, conversation } = setup(async function* () {
    try {
      yield 'First sentence. Sec';
      yield 'ond sentence. Third';
      yield ' sentence.';
    } finally {
      closed = true;
    }
  });
  conversation.start();
  await listens(mic, 1);
  mic.hear('go');
  await vi.waitFor(() => expect(speaker.spoken).toEqual(['First sentence.']));
  speaker.finish();
  await vi.waitFor(() => expect(speaker.spoken).toEqual(['First sentence.', 'Second sentence.']));
  conversation.interrupt();
  await listens(mic, 2);
  await vi.waitFor(() => expect(closed).toBe(true));
  expect(speaker.spoken).toHaveLength(2);
  expect(conversation.snapshot.active).toBe(true);
});

test('push to talk takes one turn', async () => {
  const { mic, speaker, conversation } = setup((text) => `You said ${text}.`, 'push-to-talk');
  conversation.start();
  await listens(mic, 1);
  conversation.release();
  await vi.waitFor(() => expect(speaker.spoken).toEqual(['You said stopped.']));
  speaker.finish();
  await vi.waitFor(() => expect(conversation.snapshot.active).toBe(false));
  expect(mic.listens).toBe(1);
});
