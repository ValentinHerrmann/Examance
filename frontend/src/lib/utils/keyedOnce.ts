/** Runs one task per key at a time: a call while the key's task is in flight gets the same promise, so two quick saves never create the same record twice. A settled task is dropped, so a failure can be retried. */
export function createKeyedOnce<V>(): { run(key: string, task: () => Promise<V>): Promise<V> } {
  const inFlight = new Map<string, Promise<V>>();
  return {
    run(key, task) {
      const running = inFlight.get(key);
      if (running) return running;
      const started = task().finally(() => inFlight.delete(key));
      inFlight.set(key, started);
      return started;
    },
  };
}

/** Runs the tasks of one key one after another, in call order: a slow earlier save never lands after a later one (#461). A failed task does not stop the next. */
export function createKeyedQueue(): { run<V>(key: string, task: () => Promise<V>): Promise<V> } {
  const tails = new Map<string, Promise<unknown>>();
  return {
    run(key, task) {
      const started = (tails.get(key) ?? Promise.resolve()).catch(() => undefined).then(task);
      const tail = started.finally(() => {
        if (tails.get(key) === tail) tails.delete(key);
      });
      // The tail only orders the next task; its failure is the caller's (`started`).
      tail.catch(() => undefined);
      tails.set(key, tail);
      return started;
    },
  };
}
