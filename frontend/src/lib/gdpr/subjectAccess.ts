/** GDPR Art. 15 / Art. 20 subject access export for one student: the readable, decrypted copy of their personal data that the teacher-key-encrypted `.bgproj` backup cannot serve. Mirrors erasure.ts: resolve via repositories, decrypt with the session key, record the disclosure in the audit log. */


import { db } from '#lib/db/db';
import { joinKey } from '#lib/crypto/pseudonymKey';
import type { ExamRecord, GradingReviewItem, StudentRecord } from '#lib/db/schema';
import { examRepository } from '#lib/repositories/examRepository';
import { reviewRepository } from '#lib/repositories/reviewRepository';
import { scoreRepository } from '#lib/repositories/scoreRepository';
import { studentRepository } from '#lib/repositories/studentRepository';
import { submissionRepository } from '#lib/repositories/submissionRepository';
import { examOwner, listResultDeliveries, listResultShares } from '#lib/api/resultShares';
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import { requireSessionKey, sealAuditEntry } from './audit';

async function reviewOf(examId: string, submissionId: string, key: CryptoKey | null): Promise<SubjectAccessSubmission['gradingReview']> {
  const review = await reviewRepository.getBySubmission(examId, submissionId, key);
  return review ? { items: review.items, submittedAt: review.submittedAt, repliedAt: review.repliedAt } : null;
}

export interface SubjectAccessSubmission {
  submissionId: string;
  examId: string;
  examTitle: string | null;
  totalScore: number | null;
  createdAt: string | null;
  hasScan: boolean;
  hasAnnotations: boolean;
  /** The exam version the student wrote; null for the first one. */
  version: string | null;
  /** `tickedAnswers` are the option numbers read from the sheet or set by the teacher, `parts` the points per part. */
  exerciseScores: { exerciseId: string; score: number | null; tickedAnswers: number[] | null; parts: Record<string, number | null> | null }[];
  /** The student's objections and the teacher's replies (issue #226); null when there is none. */
  gradingReview: { items: GradingReviewItem[]; submittedAt: string | null; repliedAt: string | null } | null;
}

export interface SubjectAccessExport {
  generatedAt: string;
  /** The student's keyed pseudonym, as the audit entry names it. */
  pseudonymHmac: string;
  identity: {
    studentName: string | null;
    studentNumber: string | null;
    email: string | null;
    fallbackCode: string | null;
    mebisId: string | null;
    artemisId: string | null;
    /** The number in the class list. */
    classPosition: number | null;
    timeExtension: unknown;
    largePrint: boolean;
    /** The exam version the student is planned to write. */
    plannedVersion: string | null;
  };
  /** Links to the graded PDF on the server; null when they could not be read. */
  resultLinks: { createdAt: string; expiresAt: string; contentUpdatedAt: string | null; reviewUntil: string | null }[] | null;
  /** What became of sending them; null when it could not be read. */
  deliveries: { channel: string; status: string; detail: string | null; updatedAt: string }[] | null;
  submissions: SubjectAccessSubmission[];
  /** Plain-language notes required by Art. 15(1)(a)-(h). */
  notes: string[];
}

/** The student's links and delivery statuses, which the server holds in both storage modes; null (and a note in the export) when it cannot be asked. */
async function sharingOf(examId: string, studentKey: string): Promise<Pick<SubjectAccessExport, 'resultLinks' | 'deliveries'>> {
  const own = <T extends { studentKey: string }>(rows: T[]) => rows.filter((r) => r.studentKey === studentKey);
  const [links, deliveries] = await Promise.all([
    listResultShares(examOwner(examId)).then(own).catch(() => null),
    listResultDeliveries(examOwner(examId)).then(own).catch(() => null),
  ]);
  return {
    resultLinks: links?.map(({ createdAt, expiresAt, contentUpdatedAt, reviewUntil }) => ({ createdAt, expiresAt, contentUpdatedAt, reviewUntil })) ?? null,
    deliveries: deliveries?.map(({ channel, status, detail, updatedAt }) => ({ channel, status, detail, updatedAt })) ?? null,
  };
}

/** The version's letter, or its id when the exam no longer has it. */
const versionLabel = (exam: ExamRecord | undefined, id: string | undefined): string | null =>
  id ? (exam?.versions?.find((v) => v.id === id)?.label ?? id) : null;

/** Build a decrypted export of everything held about one student (a stored record, within its exam), through the repositories so it works in both storage modes (F1). @throws if the session is locked or the student is unknown. */
export async function exportStudentData(
  who: Pick<StudentRecord, 'examId' | 'pseudonymHmac' | 'pseudonymVersion'>
): Promise<SubjectAccessExport> {
  const { examId } = who;
  const key = requireSessionKey('Unlock the workspace before exporting student data.');
  // Rows meet on the join key, whatever pseudonym version each is stored at (as erasure.ts does).
  const pseudonymHmac = await joinKey(who);

  // Every row's key is independent: match them all at once, keeping the rows' order.
  const ofThisStudent = async <T extends Parameters<typeof joinKey>[0]>(rows: T[]) => {
    const hits = await Promise.all(rows.map(async (row) => !!row.pseudonymHmac && (await joinKey(row)) === pseudonymHmac));
    return rows.filter((_, i) => hits[i]);
  };

  const student = (await ofThisStudent(await studentRepository.getByExamId(examId, key))).at(-1);
  if (!student) {
    throw new Error('No student found for that pseudonym.');
  }

  const exam = await examRepository.getById(examId, key);
  const ownSubmissions = await ofThisStudent(await submissionRepository.getByExamId(examId, key));
  const submissions: SubjectAccessSubmission[] = await Promise.all(
    ownSubmissions.map(async (sub) => ({
      submissionId: sub.id,
      examId,
      examTitle: exam?.title ?? null,
      totalScore: sub.totalScore ?? null,
      createdAt: sub.createdAt ?? null,
      version: versionLabel(exam, sub.versionId),
      hasScan: sub.hasScan ?? Boolean(sub.scanCt),
      hasAnnotations: sub.hasAnnotations ?? Boolean(sub.annotationCt),
      exerciseScores: (await scoreRepository.getBySubmissionId(examId, sub.id, key)).map((score) => ({
        exerciseId: score.exerciseId,
        score: score.score ?? null,
        tickedAnswers: score.selectedOptions ?? null,
        parts: score.partScores ?? null,
      })),
      gradingReview: await reviewOf(examId, sub.id, key),
    })),
  );

  const sharing = await sharingOf(examId, pseudonymHmac);

  // Record the disclosure under the same target as an erasure (the pseudonym's HMAC).
  await db.auditLog.add(await sealAuditEntry('EXPORT', pseudonymHmac, 'GDPR Art. 15 subject access export', key));

  return {
    generatedAt: new Date().toISOString(),
    pseudonymHmac,
    identity: {
      studentName: student.studentName ?? null,
      studentNumber: student.studentNumber ?? null,
      email: student.email ?? null,
      fallbackCode: student.fallbackCode ?? null,
      mebisId: student.mebisId ?? null,
      artemisId: student.artemisId ?? null,
      classPosition: student.classPosition ?? null,
      timeExtension: student.timeExtension ?? null,
      largePrint: !!student.largePrint,
      plannedVersion: versionLabel(exam, student.versionId),
    },
    ...sharing,
    submissions,
    notes: [
      'Scan images and grading annotations are stored encrypted; they are not included inline. Request them separately if needed.',
      resultsAreLocal()
        ? 'Submissions are linked to a pseudonym, not to a name. The mapping is stored encrypted and only in the browser that keeps the results.'
        : 'Submissions are linked to a pseudonym, not to a name. The mapping is stored encrypted on the server; only the teacher\'s key opens it.',
      ...(sharing.resultLinks && sharing.deliveries ? [] : ['The result links or their delivery status could not be read from the server; request the export again with a connection.']),
      'Retention: exam data is deleted after the retention date set for each exam.',
    ],
  };
}

/** Serialise an export as a downloadable JSON blob. */
export function toDownloadableJson(data: SubjectAccessExport): Blob {
  return new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
}
