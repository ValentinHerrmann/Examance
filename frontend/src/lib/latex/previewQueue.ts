/** Priority queue for the compiled previews of the merge dialogs (issue #251): the exam first, then the exercises, an open exercise tab ahead of the rest. */
import { effectiveLatexCompilation } from '#lib/stores/capabilities';

/** Queue priorities: lower runs first. */
export const PRIORITY = { examAngabe: 0, examLoesung: 1, openExercise: 1.5, exercise: 2 } as const;

/** Rejects the promise of a task dropped from the queue before it ran. */
export class PreviewCancelled extends Error {
  constructor() {
    super('Preview compile cancelled');
    this.name = 'PreviewCancelled';
  }
}

interface Task {
  id: string;
  owner: string;
  priority: number;
  seq: number;
  run: () => Promise<unknown>;
  resolve: (value: unknown) => void;
  reject: (err: unknown) => void;
}

export interface PreviewQueue {
  /** Runs `run` once a slot is free and no lower priority waits; a queued task with the same id is replaced (its promise rejects with `PreviewCancelled`). */
  enqueue<T>(task: { id: string; owner: string; priority: number; run: () => Promise<T> }): Promise<T>;
  /** Moves a queued task forward to `priority` (never back). */
  bump(id: string, priority?: number): void;
  /** Drops every queued task of `owner` (a dialog closed); running ones finish. */
  cancel(owner: string): void;
  /** Queued and running counts, for tests. */
  readonly size: { queued: number; running: number };
}

/** `limit` is read whenever a slot frees, so a changed engine applies to the next task. */
export function createPreviewQueue(limit: () => number): PreviewQueue {
  let queued: Task[] = [];
  let running = 0;
  let seq = 0;

  function pump(): void {
    while (running < Math.max(1, limit()) && queued.length > 0) {
      queued.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
      const task = queued.shift()!;
      running++;
      task
        .run()
        .then(task.resolve, task.reject)
        .finally(() => {
          running--;
          pump();
        });
    }
  }

  function drop(match: (t: Task) => boolean): void {
    const gone = queued.filter(match);
    queued = queued.filter((t) => !match(t));
    for (const t of gone) t.reject(new PreviewCancelled());
  }

  return {
    enqueue<T>(task: { id: string; owner: string; priority: number; run: () => Promise<T> }): Promise<T> {
      drop((t) => t.id === task.id);
      return new Promise<T>((resolve, reject) => {
        queued.push({ ...task, seq: seq++, resolve: resolve as (v: unknown) => void, reject });
        pump();
      });
    },
    bump(id, priority = PRIORITY.openExercise) {
      for (const t of queued) if (t.id === id && t.priority > priority) t.priority = priority;
    },
    cancel(owner) {
      drop((t) => t.owner === owner);
    },
    get size() {
      return { queued: queued.length, running };
    },
  };
}

/** The server engine runs two compiles at once (`LATEX_MAX_CONCURRENT_COMPILES`); the browser engine has one worker. */
export const previewQueue = createPreviewQueue(() => (effectiveLatexCompilation() === 'server' ? 2 : 1));
