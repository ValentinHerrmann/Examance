/** The exam sidebar's data (issue #414): the exam, its step badges and check stamps, read once per exam and again only when `examChanges` announces a write. */
import type { ExamRecord, ExerciseRecord } from '#lib/db/schema';
import { loadExamEncrypted, loadExamExercisesEncrypted } from '#lib/db/dbEncryption';
import { examRepository } from '#lib/repositories/examRepository';
import { refreshExamMirror } from '#lib/services/examSync';
import { submissionRepository } from '#lib/repositories/submissionRepository';
import { studentRepository } from '#lib/repositories/studentRepository';
import { examOwner, listResultDeliveries, listResultShares } from '#lib/api/resultShares';
import { latestDeliveries, undelivered } from '#lib/sharing/sendRun';
import { uniqueExercises } from '#lib/exam/versions';
import type { ExamProgressInput } from '#lib/exam/examProgress';
import { contentStamp, largePrintOf, studentsStamp, type StepChecks } from '#lib/exam/examChecks';
import { stickerEntries } from '#lib/sharing/stickerEntries';
import { examBaseMinutes } from '#lib/students/timeExtension';
import { computeMcVerificationStats, summarizeMcCheck, type McCheckSummary } from '#lib/grading/mcVerification';
import type { ExamChecksState } from '#lib/stores/shell';

export interface ExamHeaderData {
  exam: ExamRecord | null;
  submissionCount: number;
  counts: ExamProgressInput;
  checks: StepChecks;
  stamps: ExamChecksState['stamps'];
  /** Null without scans, or when neither MC items nor AI suggestions exist (no badge). */
  mc: McCheckSummary | null;
}

/** A failed read only hides its badge (never a stale or zero count); each page reports its own failed reads. */
async function attempt<T>(read: () => Promise<T>): Promise<T | undefined> {
  try {
    return await read();
  } catch (e) {
    console.error(e);
    return undefined;
  }
}

/** The exam and its exercises from one request, which also refreshes the exam's local mirror; when that fails, each from its own read with its local fallback. */
async function examWithExercises(id: string, key: CryptoKey | null): Promise<{ exam?: ExamRecord; exercises?: ExerciseRecord[] }> {
  const read = examRepository.getWithExercises(id);
  // Registered before the first await, so an MC check or grading page opened with the exam waits for fresh MC groups.
  refreshExamMirror(id, read.then((r) => r.raw), key);
  try {
    const { exam, exercises } = await read;
    return { exam, exercises };
  } catch (err) {
    console.error(err);
    const [exam, exercises] = await Promise.all([attempt(() => loadExamEncrypted(id, key)), attempt(() => loadExamExercisesEncrypted(id, key))]);
    return { exam, exercises };
  }
}

/** Reads everything the sidebar shows for exam `id`; independent reads run in parallel. */
export async function loadExamHeader(id: string, key: CryptoKey | null, opts: { resultDelivery: boolean }): Promise<ExamHeaderData> {
  const [{ exam, exercises }, subs, students, shares, deliveries] = await Promise.all([
    examWithExercises(id, key),
    attempt(() => submissionRepository.getByExamId(id, key)),
    attempt(() => studentRepository.getByExamId(id, key)),
    attempt(() => listResultShares(examOwner(id))),
    opts.resultDelivery ? attempt(() => listResultDeliveries(examOwner(id))) : undefined,
  ]);
  const counts: ExamProgressInput = {};
  if (subs) {
    counts.submissionCount = subs.length;
    counts.gradedCount = subs.filter((s) => typeof s.totalScore === 'number' && !Number.isNaN(s.totalScore)).length;
  }
  // Links per version would count an exercise in groups A and B twice.
  counts.exerciseCount = exercises ? uniqueExercises(exercises).length : undefined;
  counts.studentCount = students?.length;
  if (shares) {
    const live = shares.filter((sh) => Date.parse(sh.expiresAt) > Date.now());
    // Students with a link that still opens; a replaced link leaves an older row, so count students, not rows.
    counts.sharedCount = new Set(live.map((sh) => sh.studentKey)).size;
    // Objections the teacher has not answered yet (issue #226); the share list already carries the state, so no extra request.
    counts.objections = new Set(live.filter((sh) => sh.reviewSubmittedAt && !(sh.reviewRepliedAt && sh.reviewReplyComplete)).map((sh) => sh.studentKey)).size;
  }
  if (deliveries) counts.notReached = [...latestDeliveries(deliveries).values()].filter(undelivered).length;
  const stamps = exam && exercises && students ? { content: contentStamp(exam, exercises), students: studentsStamp(students, examBaseMinutes(exam)), large: largePrintOf(stickerEntries(students)) } : null;
  // Only a read of the scans' MC items and AI suggestions tells what is open; a page visit never does. No scans, or neither: no badge.
  const stats = subs && subs.length > 0 ? await attempt(() => computeMcVerificationStats(id, key, { exercises, submissions: subs, students })) : undefined;
  const mc = stats && (stats.totalQuestions > 0 || stats.agentItems.length > 0) ? summarizeMcCheck(stats.items, stats.agentItems) : null;
  return { exam: exam ?? null, submissionCount: subs?.length ?? 0, counts, checks: exam?.stepChecks ?? {}, stamps, mc };
}
