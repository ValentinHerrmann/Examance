/** Loads what the exercise passes and the grading start page read (issue #236): the exam, every version's exercises, the submissions and every score row in one read. */

import type { ExamRecord, ExerciseRecord, ExerciseScoreRecord, SubmissionRecord } from "#lib/db/schema";
import { loadExamEncrypted, loadExamExercisesEncrypted } from "#lib/db/dbEncryption";
import { exercisesForSubmission, uniqueExercises } from "#lib/exam/versions";
import { scoreRepository } from "#lib/repositories/scoreRepository";
import { submissionRepository } from "#lib/repositories/submissionRepository";
import { loadReviewOverview } from "#lib/sharing/reviewOverview";
import type { ObjectionRow, PassStudent } from "./exercisePass";

export interface PassData {
  exam: ExamRecord;
  /** Every exercise once, in exam order. */
  exercises: ExerciseRecord[];
  submissions: SubmissionRecord[];
  /** The pass students of an exercise (version and score rows). */
  studentsOf: (exerciseId: string) => PassStudent[];
  /** Objections with their held replies; empty when the exam has none, null when they could not be read. */
  objections: ObjectionRow[] | null;
}

/** @throws when the exam, submissions or scores cannot be read: an empty list would read as "everything graded". */
export async function loadPassData(examId: string, key: CryptoKey | null, withObjections = true): Promise<PassData> {
  const exam = await loadExamEncrypted(examId, key);
  if (!exam) throw new Error(`exam ${examId} not found`);
  const [all, submissions, rows] = await Promise.all([loadExamExercisesEncrypted(examId, key), submissionRepository.getByExamId(examId, key), scoreRepository.getByExamId(examId, key)]);
  const bySub = new Map<string, ExerciseScoreRecord[]>();
  for (const row of rows) bySub.set(row.submissionId, [...(bySub.get(row.submissionId) ?? []), row]);
  const versionIds = new Map(submissions.map((sub) => [sub.id, new Set(exercisesForSubmission(all, exam, sub).map((ex) => ex.id))]));
  const studentsOf = (exerciseId: string): PassStudent[] =>
    submissions.map((sub) => ({ id: sub.id, hasExercise: versionIds.get(sub.id)?.has(exerciseId) ?? false, rows: bySub.get(sub.id) ?? [] }));
  return { exam, exercises: uniqueExercises(all), submissions, studentsOf, objections: withObjections ? await loadObjections(examId) : [] };
}

async function loadObjections(examId: string): Promise<ObjectionRow[] | null> {
  try {
    return await loadReviewOverview(examId);
  } catch (err) {
    console.error("[grading] objections did not load:", err);
    return null;
  }
}
