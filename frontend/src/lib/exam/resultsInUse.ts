/** What an exam rebuild must keep (issue #251): own exercises with scores and versions with submissions, read in the browser so hybrid results count. Used by a fork's update and by accepting an exam proposal in place. */
import type { ExamRecord } from '#lib/db/schema';
import { versionsOf } from '#lib/exam/versions';
import { scoreRepository } from '#lib/repositories/scoreRepository';
import { submissionRepository } from '#lib/repositories/submissionRepository';

export interface ResultsInUse {
  gradedExerciseIds: Set<string>;
  versionsWithSubmissions: Set<string>;
}

/** Null when either read failed: nothing may then be rebuilt, as graded rows could be lost. */
export async function loadResultsInUse(exam: ExamRecord, key: CryptoKey | null): Promise<ResultsInUse | null> {
  const [scores, submissions] = await Promise.all([
    scoreRepository.getByExamId(exam.id, key).catch(() => null),
    submissionRepository.getByExamId(exam.id, key).catch(() => null),
  ]);
  if (scores === null || submissions === null) return null;
  // A submission without a version belongs to the first one.
  const first = versionsOf(exam)[0]?.id;
  return {
    gradedExerciseIds: new Set(scores.map((s) => s.exerciseId)),
    versionsWithSubmissions: new Set(submissions.map((s) => s.versionId ?? first).filter((id): id is string => !!id)),
  };
}
