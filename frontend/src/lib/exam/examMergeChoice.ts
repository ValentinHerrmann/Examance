/** Pure: what an exam proposal or update takes (issue #251), shared by the propose, review and update dialogs: field ticks (course fields start off), the structure tick, exercise and removal ticks and hand-merged LaTeX. */
import { COURSE_FIELDS } from '#lib/exam/examHeaderDiff';

export interface ExamMergeChoice {
  /** Content field (snake_case, `logo`) -> taken. */
  fields: Record<string, boolean>;
  structure: boolean;
  /** Exercise or part key -> taken. */
  parts: Record<string, boolean>;
  /** Removal key -> taken (the exercise goes). */
  removed: Record<string, boolean>;
  /** Merged LaTeX by part key; starts as the incoming text. */
  merges: Record<string, string>;
}

export interface ExamMergeOffer {
  fields: readonly string[];
  structure: boolean;
  parts: readonly string[];
  removed: readonly string[];
  /** Incoming LaTeX by part key, the merges' start. */
  merges?: Record<string, string>;
}

/** Every part ticked except the course fields. */
export function initialMergeChoice(offer: ExamMergeOffer): ExamMergeChoice {
  return {
    fields: Object.fromEntries(offer.fields.map((f) => [f, !COURSE_FIELDS.includes(f)])),
    structure: offer.structure,
    parts: Object.fromEntries(offer.parts.map((k) => [k, true])),
    removed: Object.fromEntries(offer.removed.map((k) => [k, true])),
    merges: { ...offer.merges },
  };
}

/** The ticked keys. */
export function ticked(record: Record<string, boolean>): string[] {
  return Object.keys(record).filter((k) => record[k]);
}

/** Merged LaTeX of taken parts, only where it differs from the incoming text. */
export function changedMerges(choice: ExamMergeChoice, incoming: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(choice.merges).filter(([k, v]) => choice.parts[k] && v !== (incoming[k] ?? '')));
}

/** Whether anything is taken at all. */
export function takesAnything(choice: ExamMergeChoice): boolean {
  return choice.structure || [choice.fields, choice.parts, choice.removed].some((r) => ticked(r).length > 0);
}
