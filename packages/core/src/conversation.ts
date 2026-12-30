import { isCancelled } from './errors.js';
import { createStore, type Subscribable } from './store.js';
import type { Listening, Voice } from './voice.js';

export interface Message {
  role: 'user' | 'assistant';
  text: string;
}

export interface ConversationConfig {
  /**
   * The app's own logic. Return the reply, or yield it in parts to have it spoken as it arrives.
   * The signal aborts when the user interrupts.
   */
  respond(
    text: string,
    context: { messages: readonly Message[]; signal: AbortSignal },
  ): string | Promise<string> | AsyncIterable<string>;
}

export interface ConversationSnapshot {
  active: boolean;
  /** Everything said so far. The last reply grows while it arrives. */
  messages: readonly Message[];
}

export interface Conversation extends Subscribable<ConversationSnapshot> {
  /**
   * In `pause-while-speaking` mode, takes turns until `stop()`. In `push-to-talk` mode, starts one
   * utterance, which `release()` ends.
   */
  start(): void;
  /** Ends a push-to-talk utterance and lets the reply begin. */
  release(): void;
  /** Cuts the reply short. In `pause-while-speaking` mode, listening resumes. */
  interrupt(): void;
  stop(): void;
}

/** Takes turns between the user and the app on top of `listen()` and `speak()`. */
export function createConversation(voice: Voice, config: ConversationConfig): Conversation {
  const store = createStore<ConversationSnapshot>({ active: false, messages: [] });
  let run: AbortController | null = null;
  let turn: AbortController | null = null;
  let listening: Listening | null = null;

  const add = (message: Message): void =>
    store.update({ messages: [...store.snapshot.messages, message] });

  async function* record(
    parts: AsyncIterable<string>,
    signal: AbortSignal,
  ): AsyncGenerator<string> {
    const before = store.snapshot.messages;
    let text = '';
    for await (const part of parts) {
      if (signal.aborted) return;
      text += part;
      store.update({ messages: [...before, { role: 'assistant', text }] });
      yield part;
    }
  }

  async function reply(text: string, signal: AbortSignal): Promise<void> {
    add({ role: 'user', text });
    voice.setThinking(true);
    try {
      const answer = config.respond(text, { messages: store.snapshot.messages, signal });
      if (typeof answer === 'object' && Symbol.asyncIterator in answer) {
        await voice.speak(record(answer, signal));
      } else {
        const full = await answer;
        if (signal.aborted || !full) return;
        add({ role: 'assistant', text: full });
        await voice.speak(full);
      }
    } finally {
      if (!signal.aborted) voice.setThinking(false);
    }
  }

  async function takeTurns(signal: AbortSignal, pushToTalk: boolean): Promise<void> {
    do {
      listening = voice.listen({ untilStopped: pushToTalk });
      const text = await listening.result;
      listening = null;
      if (signal.aborted) return;
      if (!text) continue;
      turn = new AbortController();
      try {
        await reply(text, turn.signal);
      } catch (error) {
        // An interrupted reply ends the turn, not the conversation.
        if (!turn.signal.aborted) throw error;
      } finally {
        turn = null;
      }
    } while (!pushToTalk && !signal.aborted);
  }

  function interrupt(): void {
    if (!turn) return;
    turn.abort();
    voice.setThinking(false);
    voice.stop();
  }

  function stop(): void {
    run?.abort();
    run = null;
    listening = null;
    turn?.abort();
    voice.stop();
    store.update({ active: false });
  }

  return {
    get snapshot() {
      return store.snapshot;
    },
    subscribe: store.subscribe,
    start() {
      if (run) stop();
      const controller = new AbortController();
      run = controller;
      store.update({ active: true });
      takeTurns(controller.signal, voice.snapshot.listeningMode === 'push-to-talk')
        .catch((error: unknown) => {
          // The voice reports its own errors in its snapshot. An error from respond() is the app's.
          if (!isCancelled(error) && voice.snapshot.error !== error) reportError(error);
        })
        .finally(() => {
          if (run !== controller) return;
          run = null;
          listening = null;
          store.update({ active: false });
        });
    },
    release: () => listening?.stop(),
    interrupt,
    stop,
  };
}
