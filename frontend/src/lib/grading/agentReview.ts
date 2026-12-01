/** Which AI suggestions the AI review walks (issue #368): the ones open when it starts plus the one asked for; confirmed ones are settled as the teacher leaves a student, and Next wraps around until none are left. Pure: no stores. */

import type { ExerciseRecord } from "#lib/db/schema";
import type { AgentSuggestionItem } from "./agentSuggestions";

type Item = Pick<AgentSuggestionItem, "submissionId" | "exerciseId" | "reviewedAt">;

export class AgentReviewQueue {
  /** Exercises the stepper stops at, per submission; fixed for the whole review. */
  readonly #walked = new Map<string, Set<string>>();
  /** Exercises still open, per submission. */
  readonly #open = new Map<string, Set<string>>();

  constructor(items: readonly Item[], requested?: { submissionId: string; exerciseId: string }) {
    for (const i of items) {
      const asked = i.submissionId === requested?.submissionId && i.exerciseId === requested.exerciseId;
      if (i.reviewedAt && !asked) continue;
      add(this.#walked, i.submissionId, i.exerciseId);
      if (!i.reviewedAt) add(this.#open, i.submissionId, i.exerciseId);
    }
  }

  get submissionIds(): ReadonlySet<string> {
    return new Set(this.#walked.keys());
  }

  keep(submissionId: string): (exercise: Pick<ExerciseRecord, "id">) => boolean {
    const ids = this.#walked.get(submissionId);
    return (exercise) => ids?.has(exercise.id) ?? false;
  }

  /** Marks the confirmed exercises of one submission as done. */
  settle(submissionId: string, confirmedExerciseIds: Iterable<string>): void {
    const open = this.#open.get(submissionId);
    if (!open) return;
    for (const id of confirmedExerciseIds) open.delete(id);
    if (open.size === 0) this.#open.delete(submissionId);
  }

  /** Index in `order` of the next submission after `fromIndex` with open items, wrapping to the start; null when none are left. */
  nextWithOpen(order: readonly string[], fromIndex: number): number | null {
    for (let step = 1; step <= order.length; step++) {
      const i = (fromIndex + step) % order.length;
      if (i !== fromIndex && this.#open.has(order[i])) return i;
    }
    return null;
  }
}

function add(map: Map<string, Set<string>>, key: string, value: string): void {
  const set = map.get(key) ?? new Set<string>();
  set.add(value);
  map.set(key, set);
}
