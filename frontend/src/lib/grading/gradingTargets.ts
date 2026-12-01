/** The stamp targets in grading order (issue #330): what the exercise stepper walks; an exercise with parts is graded only through its parts. */

import type { ExerciseRecord } from "#lib/db/schema";
import { gradingStore } from "./gradingStore";
import { exerciseParts, REST_KEY, restMax } from "./partScores";
import { exerciseTag } from "./scoreEdits";
import { isMcQuestion } from "./mcScore";

export interface GradingTarget {
  exercise: ExerciseRecord;
  /** "" for a whole exercise or the rest of one with parts (the stamp target of the points outside the parts), else the part letter. */
  partLabel: string;
  /** Key the score is stored under in `partInputs`: the part letter, `REST_KEY`, or null for a whole exercise. */
  partKey: string | null;
  max: number;
}

export function gradingTargets(exercises: ExerciseRecord[]): GradingTarget[] {
  return exercises.flatMap((exercise): GradingTarget[] => {
    const parts = exerciseParts(exercise);
    if (parts.length === 0) return [{ exercise, partLabel: "", partKey: null, max: exercise.maxPoints }];
    const targets: GradingTarget[] = parts.map((p) => ({ exercise, partLabel: p.label, partKey: p.label, max: p.max }));
    const rest = restMax(exercise);
    if (rest > 0) targets.push({ exercise, partLabel: "", partKey: REST_KEY, max: rest });
    return targets;
  });
}

/** Which exercises (and, for an exercise pass by part, which part keys) the stepper stops at. */
export type TargetFilter = (exercise: ExerciseRecord, partKey?: string | null) => boolean;

/** Grading skips MC questions: they are checked in the MC tab of "Check automatic results" (issue #367). */
export const skipMc: TargetFilter = (exercise) => !isMcQuestion(exercise);

/** The targets the stepper walks and a student starts on; all targets when the filter keeps none, so an all-MC exam still has one. */
export function stepTargets(exercises: ExerciseRecord[], keep: TargetFilter = skipMc): GradingTarget[] {
  return keepTargets(gradingTargets(exercises), keep);
}

/** `stepTargets` over an existing `gradingTargets` list; keeps the target objects, so `all.indexOf` finds them. */
export function keepTargets(all: GradingTarget[], keep: TargetFilter): GradingTarget[] {
  const kept = all.filter((t) => keep(t.exercise, t.partKey));
  return kept.length > 0 ? kept : all;
}

/** Index of the active target; an empty label on an exercise with parts matches its rest target if it has one, else its first target; -1 when none matches. */
export function targetIndex(targets: GradingTarget[], exerciseId: string, partLabel: string): number {
  const exact = targets.findIndex((t) => t.exercise.id === exerciseId && t.partLabel === partLabel);
  return exact >= 0 ? exact : targets.findIndex((t) => t.exercise.id === exerciseId);
}

/** Where one step goes: another target, or out of the list (then the stepper offers the neighbouring student). */
export type Step = { kind: "target"; index: number } | { kind: "before" } | { kind: "after" };

/** The target one step away, or where the step leaves the list. */
export function stepTarget(targets: GradingTarget[], index: number, dir: 1 | -1): Step {
  // No active target counts as standing just before the first one.
  const next = Math.max(index, -1) + dir;
  if (next < 0) return { kind: "before" };
  if (next >= targets.length) return { kind: "after" };
  return { kind: "target", index: next };
}

/** One step from the active target through the kept targets; an active target the filter skips (a clicked MC row) steps to the nearest kept one in that direction. */
export function stepActive(all: GradingTarget[], kept: GradingTarget[], exerciseId: string, partLabel: string, dir: 1 | -1): Step {
  const index = targetIndex(kept, exerciseId, partLabel);
  const pos = targetIndex(all, exerciseId, partLabel);
  if (index >= 0 || pos < 0) return stepTarget(kept, index, dir);
  const keptBefore = kept.filter((t) => all.indexOf(t) < pos).length;
  const next = dir === 1 ? keptBefore : keptBefore - 1;
  if (next < 0) return { kind: "before" };
  if (next >= kept.length) return { kind: "after" };
  return { kind: "target", index: next };
}

/** Input id of the target's score field in the score list. */
export function targetInputId(target: GradingTarget): string {
  return target.partKey === null ? `score-${target.exercise.id}` : `score-${target.exercise.id}-${target.partKey}`;
}

/** Makes the target the stamp target; nothing when there is none (an exam without exercises). */
export function selectTarget(target: GradingTarget | undefined): void {
  if (target) gradingStore.setActivePart(target.exercise.id, target.partLabel);
}

/** The target's short name: "2", "2\u00a0b)" or "2 Rest"; `restWord` comes from the caller (`$t` in components), so the name follows a language switch. */
export function targetTag(target: GradingTarget, restWord: string): string {
  const base = exerciseTag(target.exercise);
  if (target.partKey === null) return base;
  return target.partKey === REST_KEY ? `${base} ${restWord}` : `${base}\u00a0${target.partKey})`;
}

/** The active target, matched like `targetIndex`. */
export function activeTarget(targets: GradingTarget[], exerciseId: string, partLabel: string): GradingTarget | undefined {
  return targets[targetIndex(targets, exerciseId, partLabel)];
}
