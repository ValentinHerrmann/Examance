/** Loads what the exercise passes, the full review and the grading start pages read (issue #236): the exam, every version's exercises, the submissions and every score row in one read. */

import type { ExamRecord, ExerciseRecord, ExerciseScoreRecord, SubmissionRecord } from "#lib/db/schema";
import { loadExamEncrypted, loadExamExercisesEncrypted } from "#lib/db/dbEncryption";
import { exercisesForSubmission, uniqueExercises } from "#lib/exam/versions";
import { scoreRepository } from "#lib/repositories/scoreRepository";
import { submissionRepository } from "#lib/repositories/submissionRepository";
import { loadReviewOverview } from "#lib/sharing/reviewOverview";
import { examOrder, studentNeedsGrading, type ObjectionRow, type PassStudent } from "./exercisePass";

export interface PassData {
  exam: ExamRecord;
  /** Every exercise once, in exam order. */
  exercises: ExerciseRecord[];
  submissions: SubmissionRecord[];
  /** The pass students of an exercise (version and score rows). */
  studentsOf: (exerciseId: string) => PassStudent[];
  /** Submissions with any exercise still open (`studentNeedsGrading`). */
  wholeOpen: Set<string>;
  /** Objections with their held replies; empty when the exam has none, null when they could not be read. */
  objections: ObjectionRow[] | null;
}

/** @throws when the exam, submissions or scores cannot be read: an empty list would read as "everything graded". */
export async function loadPassData(examId: string, key: CryptoKey | null, withObjections = true): Promise<PassData> {
  const exam = await loadExamEncrypted(examId, key);
  if (!exam) throw new Error(`exam ${examId} not found`);
  const [all, submissions, rows] = await Promise.all([loadExamExercisesEncrypted(examId, key), submissionRepository.getByExamId(examId, key), scoreRepository.getByExamId(examId, key)]);
  const bySub = rowsBySubmission(rows);
  const versionIds = new Map(submissions.map((sub) => [sub.id, new Set(exercisesForSubmission(all, exam, sub).map((ex) => ex.id))]));
  const studentsOf = (exerciseId: string): PassStudent[] =>
    submissions.map((sub) => ({ id: sub.id, hasExercise: versionIds.get(sub.id)?.has(exerciseId) ?? false, rows: bySub.get(sub.id) ?? [] }));
  const wholeOpen = openSubmissions(exam, all, submissions, rows);
  return { exam, exercises: uniqueExercises(all), submissions, studentsOf, wholeOpen, objections: withObjections ? await loadObjections(examId) : [] };
}

function rowsBySubmission(rows: readonly ExerciseScoreRecord[]): Map<string, ExerciseScoreRecord[]> {
  const bySub = new Map<string, ExerciseScoreRecord[]>();
  for (const row of rows) bySub.set(row.submissionId, [...(bySub.get(row.submissionId) ?? []), row]);
  return bySub;
}

/** The full review's open students (shared by the Whole exams page and `GradingSession`): those with any exercise still needing grading. */
export function openSubmissions(exam: ExamRecord, all: ExerciseRecord[], submissions: readonly SubmissionRecord[], rows: readonly ExerciseScoreRecord[]): Set<string> {
  const bySub = rowsBySubmission(rows);
  return new Set(submissions.filter((sub) => studentNeedsGrading(exercisesForSubmission(all, exam, sub), bySub.get(sub.id) ?? [])).map((sub) => sub.id));
}

/** The full review's order and open students from one read of every score row; a failed read only costs "Next ungraded", never the review. */
export async function fullReviewWalk(examId: string, exam: ExamRecord | null, allExercises: ExerciseRecord[], all: readonly SubmissionRecord[], scoresRead: Promise<ExerciseScoreRecord[]> | null): Promise<{ order: string[]; open: Set<string> }> {
  const order = examOrder(examId, all.map((s) => s.id));
  if (!exam || !scoresRead) return { order, open: new Set() };
  try {
    return { order, open: openSubmissions(exam, allExercises, all, await scoresRead) };
  } catch (err) {
    console.error("[grade] open students did not load:", err);
    return { order, open: new Set() };
  }
}

async function loadObjections(examId: string): Promise<ObjectionRow[] | null> {
  try {
    return await loadReviewOverview(examId);
  } catch (err) {
    console.error("[grading] objections did not load:", err);
    return null;
  }
}
