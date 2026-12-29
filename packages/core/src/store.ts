/** Something with a current value that can be watched. Fits signals and React's external stores. */
export interface Subscribable<T> {
  readonly snapshot: T;
  /** Calls back after each change. Returns a function that stops it. */
  subscribe(listener: (snapshot: T) => void): () => void;
}

export interface Store<T extends object> extends Subscribable<T> {
  update(patch: Partial<T>): void;
}

export function createStore<T extends object>(initial: T): Store<T> {
  let snapshot = initial;
  const listeners = new Set<(snapshot: T) => void>();
  return {
    get snapshot() {
      return snapshot;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    update(patch) {
      const keys = Object.keys(patch) as (keyof T)[];
      if (keys.every((key) => Object.is(snapshot[key], patch[key]))) return;
      snapshot = { ...snapshot, ...patch };
      for (const listener of [...listeners]) listener(snapshot);
    },
  };
}
