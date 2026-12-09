/** Per-exam result counts for overviews (issue #414): from the exam summaries where the server holds the results, else from this browser's store. */
import type { ExamSummary } from '#lib/exam/examMapping';
import { studentRepository } from '#lib/repositories/studentRepository';
import { submissionRepository } from '#lib/repositories/submissionRepository';
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import { computeExamStats, roundAverage, type ExamStats } from '#lib/utils/examStats';

export interface ResultCounts {
  /** Submissions, graded ones and their average per exam. */
  stats: Map<string, ExamStats>;
  students: Map<string, number>;
}

/** The summaries' counts as overview figures. */
export function summaryCounts(exams: readonly ExamSummary[]): ResultCounts {
  const stats = new Map<string, ExamStats>();
  const students = new Map<string, number>();
  for (const e of exams) {
    stats.set(e.id, { avgScore: typeof e.avgScore === 'number' ? roundAverage(e.avgScore) : null, count: e.gradedCount, submissionCount: e.submissionCount });
    students.set(e.id, e.studentCount);
  }
  return { stats, students };
}

/** Counts in the account's mode: hybrid reads this browser (no scans, no identities decrypted); all-server takes `summaries`, which are null when their read failed. Throws when the figures are unknown, never answers zeros for them. */
export async function loadResultCounts(key: CryptoKey | null, summaries: Promise<readonly ExamSummary[] | null>): Promise<ResultCounts> {
  if (resultsAreLocal()) {
    const [submissions, students] = await Promise.all([submissionRepository.getAll(key), studentRepository.localCounts()]);
    return { stats: computeExamStats(submissions), students };
  }
  const exams = await summaries;
  if (!exams) throw new Error('Exam summaries unavailable');
  return summaryCounts(exams);
}
