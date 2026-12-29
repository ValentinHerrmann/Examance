import { get } from 'svelte/store';
import { examRepository } from '#lib/repositories/examRepository';
import { examChecksState } from '#lib/stores/shell';
import type { StepChecks } from './examChecks';

const queues = new Map<string, Promise<void>>();
const lastSaved = new Map<string, StepChecks>();

/** The newest checks known for the exam: the sidebar's state when it shows this exam, else the last one saved here. */
function latestChecks(examId: string, base: StepChecks): StepChecks {
  const state = get(examChecksState);
  if (state?.examId === examId) return state.checks;
  return lastSaved.get(examId) ?? base;
}

const revisions = new Map<string, number>();
/** Counts the saves of an exam that were started or finished; unchanged across a read means that read holds the newest checks. */
export const checksRevision = (examId: string): number => revisions.get(examId) ?? 0;
const bumpRevision = (examId: string) => revisions.set(examId, checksRevision(examId) + 1);

/** The checks a sidebar read found, unless a save ran meanwhile: then the newer ones already shown. */
export function checksAfterRead(examId: string, read: StepChecks, revisionAtStart: number): StepChecks {
  return checksRevision(examId) === revisionAtStart && !queues.has(examId) ? read : latestChecks(examId, read);
}

/** Saves the hand-set ticks and shows them in the sidebar at once. Saves of one exam run one after another, and each builds `update` from the checks the previous one stored, so two quick ticks never overwrite each other (issue #298); `base` is used only when nothing newer is known. */
export function saveExamChecks(examId: string, base: StepChecks, update: (checks: StepChecks) => StepChecks): Promise<void> {
  bumpRevision(examId);
  const previous = queues.get(examId) ?? Promise.resolve();
  const step = previous.then(async () => {
    const checks = update(latestChecks(examId, base));
    await examRepository.saveStepChecks(examId, checks);
    lastSaved.set(examId, checks);
    bumpRevision(examId);
    const state = get(examChecksState);
    if (state?.examId === examId) examChecksState.set({ ...state, checks });
  });
  // A failed save must not block the next one; the caller still sees its own error.
  const settled = step.catch(() => undefined);
  queues.set(examId, settled);
  void settled.then(() => {
    // Drained: `lastSaved` only bridges one burst, so a later save never builds on checks saved long ago.
    if (queues.get(examId) === settled) {
      queues.delete(examId);
      lastSaved.delete(examId);
    }
  });
  return step;
}
