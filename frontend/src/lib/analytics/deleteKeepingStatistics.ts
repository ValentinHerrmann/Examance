/** The exam delete dialogs' keep choice (issues #238, #472): applied per exam only after its delete succeeded, so an exam that stays keeps its flag. */
import { statisticsRepository } from '#lib/repositories/statisticsRepository';

export interface DeleteOutcome {
  /** Exams whose delete failed, with the error. */
  deleteFailed: { examId: string; error: unknown }[];
  /** Deleted exams whose statistics choice could not be saved. */
  keepFailed: string[];
}

/** Deletes the exams one at a time and then sets `keep` on each deleted exam's record from `records` (exam id to record id). */
export async function deleteKeepingStatistics(
  examIds: readonly string[],
  records: Readonly<Record<string, string>>,
  keep: boolean,
  deleteExam: (examId: string) => Promise<void>,
): Promise<DeleteOutcome> {
  const outcome: DeleteOutcome = { deleteFailed: [], keepFailed: [] };
  for (const examId of examIds) {
    try {
      await deleteExam(examId); // NOSONAR: sequential, so a refused delete is reported per exam
    } catch (error) {
      outcome.deleteFailed.push({ examId, error });
      continue;
    }
    const recordId = records[examId];
    if (!recordId) continue;
    try {
      await statisticsRepository.setKeep(recordId, keep);
    } catch (err) {
      console.warn('Statistics keep choice not saved:', err);
      outcome.keepFailed.push(examId);
    }
  }
  return outcome;
}
