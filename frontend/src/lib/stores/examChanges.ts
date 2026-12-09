/** Exam-changed signal (issue #414): every write of exam-scoped data announces its exam here; the exam sidebar reloads then, and on a page change or tab return only once its data is older than a minute. Dependency-free so repositories can import it without a cycle. */
import { writable, type Readable } from 'svelte/store';

/** The last announced change; `examId` null means "any exam" (a library edit, an offline-queue flush). */
export interface ExamChange {
  examId: string | null;
  seq: number;
}

const store = writable<ExamChange>({ examId: null, seq: 0 });
let seq = 0;

export const examChanges: Readable<ExamChange> = { subscribe: store.subscribe };

/** Announces a finished write of `examId`'s data; undefined is ignored (a record without an exam). */
export function emitExamChanged(examId: string | null | undefined): void {
  if (examId === undefined) return;
  store.set({ examId, seq: ++seq });
}

/** Announces a write that may touch every exam (exercise library, replayed offline writes). */
export function emitAllExamsChanged(): void {
  emitExamChanged(null);
}

/** A running watch: `stop` drops a pending reload, `flush` runs a pending or stale one now (another exam page, tab visible again), `loaded` marks a successful load. */
export interface ExamWatch {
  stop(): void;
  flush(): void;
  loaded(): void;
}

/** Whether a revisit reloads: a pending local change always, else only a load older than `staleAfterMs` (outside writes: objections, agent suggestions, other tabs). */
export function revisitReloads(pending: boolean, lastLoadedAt: number, now: number, staleAfterMs: number): boolean {
  return pending || now - lastLoadedAt > staleAfterMs;
}

/** Calls `reload` `delayMs` after the last change of `examId` (or of any exam), at most once per `minGapMs`: grading autosaves every few seconds and must not reload the sidebar each time. The staleness clock starts now: the caller's first load runs alongside. */
export function watchExamChanges(
  examId: string,
  reload: () => void,
  { delayMs = 300, minGapMs = 0, staleAfterMs = Infinity }: { delayMs?: number; minGapMs?: number; staleAfterMs?: number } = {}
): ExamWatch {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let lastRun = -Infinity;
  let lastLoadedAt = Date.now();
  let seen = seq;
  const run = () => {
    if (timer) clearTimeout(timer);
    timer = null;
    lastRun = Date.now();
    reload();
  };
  const stopStore = store.subscribe((change) => {
    // The subscribe call replays the current value: only later changes count.
    if (change.seq === seen) return;
    seen = change.seq;
    if (change.examId !== null && change.examId !== examId) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(run, Math.max(delayMs, lastRun + minGapMs - Date.now()));
  });
  return {
    stop() {
      if (timer) clearTimeout(timer);
      timer = null;
      stopStore();
    },
    flush() {
      if (revisitReloads(timer !== null, lastLoadedAt, Date.now(), staleAfterMs)) run();
    },
    loaded() {
      lastLoadedAt = Date.now();
    },
  };
}
