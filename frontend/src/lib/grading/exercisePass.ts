/** Grading by exercise (issue #236, docs/dev/grading_by_exercise.md): which students an exercise pass walks and in which order. Pure: no stores, repositories or i18n. */

import type { ExerciseScoreRecord } from "#lib/db/schema";
import { compareCodeUnits } from "#lib/utils/compare";
import { agentUnitPart, isUnconfirmedAgentUnit, lastScorePerExercise } from "./agentSuggestions";
import { storedScore } from "./gradingSheet";
import { isMcQuestion } from "./mcScore";
import { exerciseParts, hasPartValues, partOverrideKey, partTotal, prunePartScores, REST_KEY, restMax, type PartExercise } from "./partScores";

/** What one pass grades: a whole exercise (`partKey` null, all its parts on one student before the next) or one part (a letter, or `REST_KEY`). */
export interface PassUnit {
  exerciseId: string;
  partKey: string | null;
}

export type PassKind = "grade" | "objections";

type Row = Pick<ExerciseScoreRecord, "exerciseId" | "score" | "partScores" | "omrMeta">;
type Ex = PartExercise & { questionType?: string };

/** The units of an exercise: the whole exercise, or one per part (plus the rest when it carries points); MC questions have none (they are checked in the MC tab). */
export function passUnits(ex: Ex, byPart: boolean): PassUnit[] {
  if (isMcQuestion(ex)) return [];
  const parts = exerciseParts(ex);
  if (!byPart || parts.length === 0) return [{ exerciseId: ex.id, partKey: null }];
  const units: PassUnit[] = parts.map((p) => ({ exerciseId: ex.id, partKey: p.label }));
  if (restMax(ex) > 0) units.push({ exerciseId: ex.id, partKey: REST_KEY });
  return units;
}

/** The exercise's score as the grade page loads it (`buildGradingSheet`): from the parts when graded part by part, else the stored score. */
function exerciseScore(ex: Ex, row: Row | undefined): number | null {
  const parts = prunePartScores(ex, row?.partScores);
  return hasPartValues(parts) ? partTotal(ex, parts) : storedScore(row as ExerciseScoreRecord | undefined);
}

/** Whether the unit still needs points: no score for the exercise, or for a part no value of its own (a score typed for the whole exercise counts for its parts). */
export function unitOpen(ex: Ex, unit: PassUnit, row: Row | undefined): boolean {
  if (unit.partKey === null) return exerciseScore(ex, row) === null;
  const parts = prunePartScores(ex, row?.partScores);
  if (!hasPartValues(parts) && storedScore(row as ExerciseScoreRecord | undefined) !== null) return false;
  if (unit.partKey === REST_KEY) return exerciseScore(ex, row) === null && typeof parts[REST_KEY] !== "number";
  return typeof parts[unit.partKey] !== "number";
}

/** Stable pseudo-random rank (FNV-1a): different per exercise and part, the same after a reload, so Prev and resuming stay predictable. */
export function shuffleRank(examId: string, unit: PassUnit, submissionId: string): number {
  const text = `${examId}:${unit.exerciseId}:${unit.partKey ?? ""}:${submissionId}`;
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.codePointAt(i) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

export interface PassStudent {
  id: string;
  /** Whether the student's version has the exercise (issues #339, #348). */
  hasExercise: boolean;
  rows: readonly Row[];
}

export interface PassOrder {
  /** Submission ids in walking order. */
  order: string[];
  /** Of them, the students with an open AI suggestion (walked first). */
  aiOpen: number;
}

/** Students the grading pass of a unit walks: first those with an open AI suggestion for the exercise, then the ungraded ones, each block in `shuffleRank` order. */
export function gradingPassOrder(examId: string, ex: Ex, unit: PassUnit, students: readonly PassStudent[]): PassOrder {
  const ai: string[] = [];
  const open: string[] = [];
  // A part unit walks first the students whose suggestion for that part is open (issue #237).
  const part = agentUnitPart(ex, unit.partKey);
  for (const st of students) {
    if (!st.hasExercise) continue;
    const row = lastScorePerExercise(st.rows).get(ex.id);
    if (isUnconfirmedAgentUnit(row?.omrMeta, part)) ai.push(st.id);
    else if (unitOpen(ex, unit, row)) open.push(st.id);
  }
  const rank = (a: string, b: string) => shuffleRank(examId, unit, a) - shuffleRank(examId, unit, b) || compareCodeUnits(a, b);
  ai.sort(rank);
  open.sort(rank);
  return { order: [...ai, ...open], aiOpen: ai.length };
}

/** Whether an objection key belongs to the unit: the exercise's own key or one of its parts' (`partOverrideKey`). */
export function unitHasKey(unit: PassUnit, key: string): boolean {
  if (unit.partKey !== null) return key === partOverrideKey(unit.exerciseId, unit.partKey);
  return key === unit.exerciseId || key.startsWith(`${unit.exerciseId}#`);
}

export interface ObjectionItem {
  key: string;
  objection: string;
  reply: string;
  /** A held reply text (issue #236), not sent yet. */
  draft?: string;
  pointsBefore: number | null;
  pointsAfter: number | null;
}

export interface ObjectionRow {
  submissionId: string | null;
  submittedAt: string | null;
  items: readonly ObjectionItem[];
}

/** An objected item counts as answered by a sent or held reply text or a points change (`reviewStatus.itemAnswered`). */
export function objectionOpen(item: ObjectionItem): boolean {
  if (!item.objection.trim()) return false;
  const text = (item.reply || item.draft || "").trim();
  const moved = item.pointsBefore !== null && item.pointsAfter !== null && item.pointsBefore !== item.pointsAfter;
  return text === "" && !moved;
}

/** Students the objection pass of a unit walks: an unanswered objection for it, oldest objection first. */
export function objectionPassOrder(unit: PassUnit, rows: readonly ObjectionRow[]): string[] {
  return rows
    .filter((r) => r.submissionId && r.items.some((i) => unitHasKey(unit, i.key) && objectionOpen(i)))
    .sort((a, b) => (a.submittedAt ?? "").localeCompare(b.submittedAt ?? ""))
    .map((r) => r.submissionId as string);
}

/** The next unit with open students after `current` in exam order, wrapping around; null when every other unit is done. */
export function nextOpenUnit(units: readonly PassUnit[], current: PassUnit, openCount: (unit: PassUnit) => number): PassUnit | null {
  const same = (u: PassUnit) => u.exerciseId === current.exerciseId && u.partKey === current.partKey;
  // An unknown current unit (-1) starts the search at the first one.
  const at = units.findIndex(same);
  for (let step = 1; step <= units.length; step++) {
    const unit = units[(at + step + units.length) % units.length];
    if (!same(unit) && openCount(unit) > 0) return unit;
  }
  return null;
}

/** Whether the stepper stops at a target in the pass: the unit's exercise, and for a part unit only that part. */
export function unitKeeps(unit: PassUnit): (exercise: { id: string }, partKey?: string | null) => boolean {
  return (exercise, partKey) => exercise.id === unit.exerciseId && (unit.partKey === null || partKey === unit.partKey);
}

/** Progress of one exercise for the grading start page. */
export interface ExerciseProgress {
  exerciseId: string;
  /** Students whose version has the exercise. */
  total: number;
  /** Students the grading pass would walk (open AI suggestions and ungraded). */
  open: number;
  aiOpen: number;
  objections: number;
}

/** Per exercise (in the given order, MC questions left out): how many students the pass would still walk. */
export function passProgress(examId: string, exercises: readonly Ex[], studentsOf: (exerciseId: string) => readonly PassStudent[], objectionRows: readonly ObjectionRow[]): ExerciseProgress[] {
  return exercises.filter((ex) => !isMcQuestion(ex)).map((ex) => {
    const unit = { exerciseId: ex.id, partKey: null };
    const students = studentsOf(ex.id);
    const { order, aiOpen } = gradingPassOrder(examId, ex, unit, students);
    return { exerciseId: ex.id, total: students.filter((s) => s.hasExercise).length, open: order.length, aiOpen, objections: objectionPassOrder(unit, objectionRows).length };
  });
}
