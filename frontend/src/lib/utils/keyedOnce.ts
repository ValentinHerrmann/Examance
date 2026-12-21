/** Runs one task per key at a time: a call while the key's task is in flight gets the same promise, so two quick saves never create the same record twice. A settled task is dropped, so a failure can be retried; with `keepLast` the newest key's result is kept until another key runs or `forget()`, so two readers of one record share one read (#461). */
export function createKeyedOnce<V>(options: { keepLast?: boolean } = {}): { run(key: string, task: () => Promise<V>): Promise<V>; forget(): void } {
  const inFlight = new Map<string, Promise<V>>();
  let last: { key: string; value: Promise<V> } | null = null;
  return {
    run(key, task) {
      const held = inFlight.get(key) ?? (last?.key === key ? last.value : undefined);
      if (held) return held;
      const started = task().finally(() => inFlight.delete(key));
      inFlight.set(key, started);
      if (options.keepLast) {
        const kept = { key, value: started };
        last = kept;
        // A failed read is never handed out again.
        started.catch(() => {
          if (last === kept) last = null;
        });
      }
      return started;
    },
    forget() {
      last = null;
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
