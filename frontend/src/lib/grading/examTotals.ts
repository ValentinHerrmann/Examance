/** One exam total for every view (grading session, score grid, printed score boxes, results): points, maxima and the grade from the exam's key. */
import { calculateGradeDetail, type GradeDetail } from '#lib/analytics/gradingKey';
import type { GradingKeyConfig } from '#lib/db/schema';
import { round2 } from '#lib/utils/decimals';

type Score = number | null | undefined;

/** A real score; null, undefined and NaN are ungraded. */
export const isScore = (value: Score): value is number => typeof value === 'number' && !Number.isNaN(value);

/** The exam's maximum: the exercises' maxima summed, a missing one counts 0. */
export function sumMaxPoints(exercises: readonly { maxPoints?: number | null }[]): number {
  return exercises.reduce((sum, ex) => sum + (ex.maxPoints || 0), 0);
}

/** The scores summed and rounded to two decimals; ungraded ones count 0. */
export function sumScores(scores: readonly Score[]): number {
  return round2(scores.reduce<number>((sum, s) => sum + (isScore(s) ? s : 0), 0));
}

/** The total of a fully graded set; undefined while any score is missing (or there are none). */
export function completeTotal(scores: readonly Score[]): number | undefined {
  return scores.length > 0 && scores.every(isScore) ? sumScores(scores) : undefined;
}

export interface ExamTotals {
  gradedCount: number;
  isComplete: boolean;
  /** Points of the graded exercises, rounded to two decimals. */
  score: number;
  maxPoints: number;
  /** Maximum of the graded exercises only. */
  gradedMaxPoints: number;
  /** Grade projected from the exercises graded so far; null without a key or a graded maximum. */
  gradeSoFar: GradeDetail | null;
  /** The grade once every exercise is graded, else null. */
  grade: GradeDetail | null;
}

/** Totals of one student's exam; `scores[i]` belongs to `exercises[i]`. */
export function examTotals(exercises: readonly { maxPoints?: number | null }[], scores: readonly Score[], gradingKey?: GradingKeyConfig): ExamTotals {
  const graded = exercises.filter((_, i) => isScore(scores[i]));
  const score = sumScores(scores.slice(0, exercises.length));
  const gradedMaxPoints = sumMaxPoints(graded);
  const isComplete = exercises.length > 0 && graded.length === exercises.length;
  const gradeSoFar = graded.length > 0 ? calculateGradeDetail(score, gradedMaxPoints, gradingKey) : null;
  return { gradedCount: graded.length, isComplete, score, maxPoints: sumMaxPoints(exercises), gradedMaxPoints, gradeSoFar, grade: isComplete ? gradeSoFar : null };
}
