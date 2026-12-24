/** Artemis through the server's allow-listed relay and result links by e-mail: reading (class lists, quiz scores, issue #443) for every teacher, sending (issue #209) behind the `result_delivery` switch. Online-only and `silentError`: the dialogs report per student. The Artemis token passes through and is never stored, here or on the server. */

import { api, ApiError } from './client';
import type { ApiSchemas } from './schemas';
import { ownerChanged, type ShareOwner } from './resultShares';

const quiet = { silentError: true } as const;

/** The localized message, plus the server's diagnostic detail (HTTP status, step, Artemis error key) when Artemis itself failed, so an endpoint move shows in the dialog without server logs. */
export function artemisErrorText(err: unknown): string {
  if (!(err instanceof Error)) return String(err);
  const detail = err instanceof ApiError && err.code === 'ERR_ARTEMIS_UPSTREAM' ? err.body?.detail : undefined;
  return typeof detail === 'string' && detail !== err.message ? `${err.message} (${detail})` : err.message;
}

export interface ArtemisCourse {
  /** Host name of the Artemis instance, e.g. `artemis.tum.de`; the server allows only its configured hosts. */
  host: string;
  courseId: number;
  /** The teacher's Artemis session token (the `jwt` cookie). */
  jwt: string;
}

export interface ArtemisStudent {
  id: number;
  name: string;
  login: string | null;
  email: string | null;
}

const course = (c: ArtemisCourse) => ({ host: c.host, course_id: c.courseId, jwt: c.jwt });

/** Which exam or sheet use and student a send is for, so the server keeps its outcome as the student's delivery status (issue #221). */
export interface DeliveryTarget {
  owner: ShareOwner;
  /** The student's pseudonym the share is stored under. */
  studentKey: string;
}

/** The owner as the integration endpoints name it (`sheet_course_id`: Artemis has its own `course_id`). */
const ownerFields = (owner: ShareOwner): Record<string, string> =>
  owner.kind === 'exam' ? { exam_id: owner.examId } : { sheet_course_id: owner.courseId, sheet_scope_key: owner.scopeKey };

export async function fetchArtemisStudents(c: ArtemisCourse): Promise<ArtemisStudent[]> {
  return (await api.post<{ students: ArtemisStudent[] }>('/integrations/artemis/students', course(c), quiet)).students;
}

export interface ArtemisQuiz {
  id: number;
  title: string;
  /** Null when Artemis gave none. */
  max_points: number | null;
  release_date: string | null;
  start_date: string | null;
  due_date: string | null;
}

export interface ArtemisScore {
  login: string;
  name: string;
  /** Percent of the exercise's maximum. */
  score: number;
}

/** The quiz exercises of an Artemis course (issue #443). */
export async function fetchArtemisQuizzes(c: ArtemisCourse): Promise<ArtemisQuiz[]> {
  return (await api.post<{ quizzes: ArtemisQuiz[] }>('/integrations/artemis/quizzes', course(c), quiet)).quizzes;
}

/** Each participant's score in percent on one Artemis exercise, the latest result per login (issue #443). */
export async function fetchArtemisScores(c: ArtemisCourse, exerciseId: number): Promise<ArtemisScore[]> {
  return (await api.post<{ scores: ArtemisScore[] }>('/integrations/artemis/scores', { ...course(c), exercise_id: exerciseId }, quiet)).scores;
}

/** Posts *content* into the teacher's direct chat with the student. */
export async function sendArtemisMessage(c: ArtemisCourse, userId: number, content: string, target: DeliveryTarget): Promise<void> {
  // The server records the delivery either way, so the sidebar's count follows even a failed send.
  try {
    await api.post('/integrations/artemis/messages', { ...course(c), user_id: userId, content, ...ownerFields(target.owner), student_key: target.studentKey }, quiet);
  } finally {
    ownerChanged(target.owner);
  }
}

/** Uploads a PDF into the direct chat with the student, with *message* above the attachment. */
export async function sendArtemisFile(c: ArtemisCourse, userId: number, filename: string, pdf: Uint8Array, message: string, target: DeliveryTarget): Promise<void> {
  const form = new FormData();
  form.append('host', c.host);
  form.append('course_id', String(c.courseId));
  form.append('jwt', c.jwt);
  form.append('user_id', String(userId));
  form.append('message', message);
  for (const [name, value] of Object.entries(ownerFields(target.owner))) form.append(name, value);
  form.append('student_key', target.studentKey);
  form.append('file', new Blob([pdf as BlobPart], { type: 'application/pdf' }), filename);
  try {
    await api.postForm('/integrations/artemis/files', form, quiet);
  } finally {
    ownerChanged(target.owner);
  }
}

export interface ResultMail {
  email: string;
  /** `joinKey` of the student; the server records the outcome under it. */
  studentKey: string;
  url: string;
  expiresAt: Date;
  /** The key or code, only when the teacher chose to send it along. */
  code?: string;
}

/** The indexes of the recipients not mailed; `unlinked` are those of them whose link has expired or was revoked. */
export interface UnsentMails {
  failed: number[];
  unlinked: number[];
  /** Handed over without an answer: these mails may have been delivered. */
  unclear: number[];
}

/** Lists the students of a run as waiting before its first mail goes out, so a run that stops anywhere leaves who is still missing. */
export async function announceResultMails(owner: ShareOwner, studentKeys: readonly string[]): Promise<void> {
  await api.post('/integrations/mail/runs', { ...ownerFields(owner), student_keys: studentKeys }, quiet).finally(() => ownerChanged(owner));
}

/** Sends each student their result link; returns who was not mailed. *kind* `review_reply` mails "your teacher answered your objection" instead of the result text (issue #226); a sheet owner always sends the sheet text (issue #427). */
export async function sendResultMails(owner: ShareOwner, examTitle: string, locale: string, recipients: readonly ResultMail[], kind: 'result' | 'review_reply' = 'result'): Promise<UnsentMails> {
  const mailKind = owner.kind === 'sheet' ? 'sheet' : kind;
  const res = await api.post<ApiSchemas['ResultMailsSent']>(
    '/integrations/mail/results',
    {
      ...ownerFields(owner),
      exam_title: examTitle,
      locale: locale === 'en' ? 'en' : 'de',
      ...(mailKind === 'result' ? {} : { kind: mailKind }),
      recipients: recipients.map((r) => ({ email: r.email, student_key: r.studentKey, url: r.url, expires_at: r.expiresAt.toISOString(), ...(r.code ? { code: r.code } : {}) })),
    },
    // The server hands out the mails before it answers.
    { ...quiet, longTimeout: true }
  ).finally(() => ownerChanged(owner));
  // An API from before 0.11 answers without the last two.
  return { failed: res.failed, unlinked: res.unlinked ?? [], unclear: res.unclear ?? [] };
}
