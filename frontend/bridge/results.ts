/** Read-side of the student tools: an exam, its submissions, opened score rows and identities, built with the app's pure mappers and codecs, so the connector reads exactly what the browser reads in `all-server` mode. */
import { mapApiToExamRecord } from '#lib/exam/examMapping';
import { mapApiToExerciseRecord } from '#lib/exercise-library/exerciseMapping';
import { mapApiToStudentRecord, mapApiToSubmissionRecord, scoreFromApi } from '#lib/repositories/resultMapping';
import { openRecord, SCORE_CODEC, STUDENT_CODEC } from '#lib/crypto/recordCodec';
import { openedAgentScore } from '#lib/db/agentWritten';
import { buildSubmissionMapWith } from '#lib/utils/submissionJoin';
import { formatStudentName } from '#lib/utils/studentQr';
import type { ApiSchemas, ExamApi } from '#lib/api/schemas';
import type { ExamRecord, ExerciseRecord, ExerciseScoreRecord, StudentRecord, SubmissionRecord } from '#lib/db/schema';
import { ApiError } from './api';
import type { KeyRing } from './keys';
import { idPart, type ToolContext } from './tools/common';

export interface ExamData {
  exam: ExamRecord;
  /** One entry per version link, as the app's loaders return them. */
  exercises: ExerciseRecord[];
}

export async function loadExam(ctx: ToolContext, examId: string): Promise<ExamData> {
  const remote = await ctx.api.get<ExamApi>(`/exams/${idPart(examId)}`);
  return { exam: mapApiToExamRecord(remote), exercises: (remote.exercises ?? []).map(mapApiToExerciseRecord) };
}

export async function loadSubmissions(ctx: ToolContext, examId: string): Promise<SubmissionRecord[]> {
  const rows = await ctx.api.get<ApiSchemas['SubmissionResponse'][]>(`/exams/${idPart(examId)}/submissions`);
  return rows.map((row) => mapApiToSubmissionRecord(row, examId));
}

export const submissionPath = (examId: string, subId: string) => `/exams/${idPart(examId)}/submissions/${idPart(subId)}`;

/** One submission without its scan: read alone with scans:read, else picked from the exam's list (all results:read reaches); a class run calls this per submission. */
export async function loadSubmission(ctx: ToolContext, examId: string, subId: string): Promise<SubmissionRecord> {
  const missing = () => new Error(`No submission ${subId} in this exam.`);
  if (!ctx.scopes.has('scans:read')) {
    const sub = (await loadSubmissions(ctx, examId)).find((s) => s.id === subId);
    if (!sub) throw missing();
    return sub;
  }
  try {
    return mapApiToSubmissionRecord(await ctx.api.get(submissionPath(examId, subId), { include_scan: false }), examId);
  } catch (err: unknown) {
    if (err instanceof ApiError && err.status === 404) throw missing();
    throw err;
  }
}

/** Every score row of the exam, opened; a row that does not open keeps `decryptFailed` and is never written back. */
export async function loadScores(ctx: ToolContext, keys: KeyRing, examId: string, submissionId?: string): Promise<ExerciseScoreRecord[]> {
  const path = submissionId ? `/exams/${idPart(examId)}/submissions/${idPart(submissionId)}/scores` : `/exams/${idPart(examId)}/scores`;
  const [rows, k] = await Promise.all([ctx.api.get<ApiSchemas['ExerciseScoreResponse'][]>(path), keys.get()]);
  // The same reading as the app's: the points are open or locked here exactly as the teacher sees them.
  return Promise.all(rows.map(async (row) => openedAgentScore(await openRecord({ ...scoreFromApi(row), ...(row.submission_id ? {} : { submissionId }) }, k.key, SCORE_CODEC, { fallbackKeys: k.fallbackKeys }))));
}

/** Opened identities, or null without `students:read`. */
export async function loadStudents(ctx: ToolContext, keys: KeyRing, examId: string): Promise<StudentRecord[] | null> {
  if (!ctx.scopes.has('students:read')) return null;
  const [rows, k] = await Promise.all([ctx.api.get<ApiSchemas['StudentIdentityResponse'][]>(`/exams/${idPart(examId)}/students`), keys.get()]);
  return Promise.all(rows.map((row) => openRecord(mapApiToStudentRecord(row, examId), k.key, STUDENT_CODEC, { fallbackKeys: k.fallbackKeys })));
}

/** A short stand-in for a student without `students:read`: never the pseudonym itself. */
export const submissionLabel = (submissionId: string) => `Submission ${submissionId.slice(0, 8)}`;

/** Submission id -> the student behind it (display name, class position), only for what `students:read` opened. */
export async function studentsBySubmission(keys: KeyRing, submissions: SubmissionRecord[], students: StudentRecord[] | null): Promise<Map<string, StudentRecord>> {
  const out = new Map<string, StudentRecord>();
  if (!students?.length) return out;
  const map = await buildSubmissionMapWith((await keys.get()).master, submissions, students);
  for (const st of students) {
    const sub = map.get(st.pseudonymHmac) ?? (st.fallbackCode ? map.get(st.fallbackCode) : undefined);
    if (sub && !out.has(sub.id)) out.set(sub.id, st);
  }
  return out;
}

export const studentName = (st: StudentRecord | undefined) => (st ? formatStudentName(st.studentName) || st.fallbackCode || undefined : undefined);
