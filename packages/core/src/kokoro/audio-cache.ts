import { cancelled } from '../errors.js';

/** `now` is being spoken, `next` follows it, and `later` may be spoken at some point. */
export type Priority = 'now' | 'next' | 'later';

export type Audio = Float32Array[];

/** Runs one piece of work when its turn comes. */
export type Run = (work: () => Promise<Float32Array>) => Promise<Float32Array>;

export interface CachedAudio {
  readonly key: string;
  readonly audio: Promise<Audio>;
}

interface Entry extends CachedAudio {
  audio: Promise<Audio>;
  priority: Priority;
  started: boolean;
  dropped: boolean;
  /** Asked for again while it was being spoken, as in "No. No." */
  again: boolean;
}

interface Job {
  entry: Entry;
  start(): Promise<void>;
  cancel(): void;
}

const order: Priority[] = ['now', 'next', 'later'];

/**
 * Audio that is made ahead of its use. The engine makes one piece at a time and cannot be
 * interrupted, so the pieces wait here, where urgent ones can still go first.
 */
export function createAudioCache(limit = 4) {
  const entries = new Map<string, Entry>();
  let waiting: Job[] = [];
  let busy = false;

  function startNext(): void {
    if (busy) return;
    const job = order
      .map((priority) => waiting.find(({ entry }) => entry.priority === priority))
      .find(Boolean);
    if (!job) return;
    waiting = waiting.filter((item) => item !== job);
    busy = true;
    job.entry.started = true;
    void job.start().finally(() => {
      busy = false;
      startNext();
    });
  }

  const runFor =
    (entry: Entry): Run =>
    (work) =>
      new Promise((resolve, reject) => {
        if (entry.dropped) return reject(cancelled());
        waiting.push({
          entry,
          start: () => work().then(resolve, reject),
          cancel: () => reject(cancelled()),
        });
        startNext();
      });

  function remove(entry: Entry): void {
    entry.dropped = true;
    if (entries.get(entry.key) === entry) entries.delete(entry.key);
    const dropped = waiting.filter((job) => job.entry === entry);
    waiting = waiting.filter((job) => job.entry !== entry);
    for (const job of dropped) job.cancel();
  }

  function makeRoom(newest: Entry): void {
    for (const priority of ['later', 'next'] as const) {
      for (const entry of [...entries.values()]) {
        if (entries.size <= limit) return;
        if (entry !== newest && entry.priority === priority) remove(entry);
      }
    }
  }

  return {
    /** Returns the audio for this key, and calls `make` only if nobody has asked for it yet. */
    get(key: string, priority: Priority, make: (run: Run) => Promise<Audio>): CachedAudio {
      const present = entries.get(key);
      if (present) {
        if (present.priority === 'now') present.again = true;
        else if (order.indexOf(priority) < order.indexOf(present.priority)) {
          present.priority = priority;
        }
        return present;
      }
      const entry: Entry = {
        key,
        audio: Promise.resolve([]),
        priority,
        started: false,
        dropped: false,
        again: false,
      };
      entries.set(key, entry);
      entry.audio = make(runFor(entry));
      // The one who speaks it reports the error. Without one, the next attempt starts afresh.
      entry.audio.catch(() => remove(entry));
      makeRoom(entry);
      return entry;
    },
    /** Call this when the audio has been spoken to the end. */
    spoken(item: CachedAudio): void {
      const entry = item as Entry;
      if (!entry.again) return remove(entry);
      entry.again = false;
      entry.priority = 'next';
    },
    /** Call this when speech was cut short. Finished work is kept, in case it is spoken again. */
    cancel(item: CachedAudio): void {
      const entry = item as Entry;
      entry.again = false;
      if (entry.started) entry.priority = 'later';
      else remove(entry);
    },
  };
}
