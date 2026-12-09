/** Exam-changed signal (issue #414): every write of exam-scoped data announces its exam here, and the exam sidebar reloads only then, never on navigation. Dependency-free so repositories can import it without a cycle. */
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

/** Calls `reload` once `delayMs` after the last change of `examId` (or of any exam); returns the unsubscribe, which also drops a pending call. */
export function watchExamChanges(examId: string, reload: () => void, delayMs = 300): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let seen = seq;
  const stop = store.subscribe((change) => {
    // The subscribe call replays the current value: only later changes count.
    if (change.seq === seen) return;
    seen = change.seq;
    if (change.examId !== null && change.examId !== examId) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      reload();
    }, delayMs);
  });
  return () => {
    if (timer) clearTimeout(timer);
    timer = null;
    stop();
  };
}
