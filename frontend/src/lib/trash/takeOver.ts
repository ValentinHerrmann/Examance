/** Takes the results in the server's trash over into this browser's, for an account whose results now live here (docs/dev/trash.md, "Moving to the browser"). Nothing leaves the server before it was read back from IndexedDB. */
import { get } from 'svelte/store';
import { db } from '#lib/db/db';
import { decryptReview, decryptScore, decryptStudent, encryptReview, encryptScore, encryptStudent, encryptSubmission } from '#lib/db/dbEncryption';
import type { MaybeUndecryptable } from '#lib/db/decryptGuard';
import type { CourseRecord, LocalTrashRecord, SubmissionRecord } from '#lib/db/schema';
import { joinKey } from '#lib/crypto/pseudonymKey';
import { mapApiToStudentRecord, mapApiToSubmissionRecord, scoreFromApi, type SubmissionWire } from '#lib/repositories/resultMapping';
import { fromApi as reviewFromApi } from '#lib/repositories/reviewRepository';
import {
  mapApiToEnrolment,
  mapApiToGradeEntry,
  mapApiToGradeItem,
  mapApiToParticipationNote,
  mapApiToRosterStudent,
  sealedFields,
  type EnrolmentApi,
  type EntryApi,
  type ItemApi,
  type NoteApi,
} from '#lib/repositories/sealedMapping';
import { asKeyed } from '#lib/repositories/studentRepository';
import { fetchScanAt } from '#lib/repositories/submissionRepository';
import type { ApiSchemas } from '#lib/api/schemas';
import { sessionStore } from '#lib/stores/session';
import { errorStatus } from '#lib/utils/errorText';
import { getServerTrashResults, listServerTrashResults, trashScanPath } from './api';

type EntryResults = ApiSchemas['TrashResultsOut'];

/** Every record opened, or an error: a row this key does not open must stay where it is. */
function readable<T extends MaybeUndecryptable>(records: T[]): T[] {
  if (records.some((r) => r.decryptFailed)) throw new Error('A deleted result could not be read with this account key.');
  return records;
}

/** A trashed paper as this browser stores it: scan fetched on its own, pseudonym keyed. */
async function submissionFrom(entryId: string, wire: SubmissionWire, key: CryptoKey): Promise<SubmissionRecord> {
  const row = mapApiToSubmissionRecord(wire, '');
  const scan = row.hasScan ? await fetchScanAt(trashScanPath(entryId, row.id)) : null;
  if (row.hasScan && !scan) throw new Error(`The scan of the deleted submission ${row.id} could not be read.`);
  const keyed = { ...row, ...(scan ? { scanCt: scan.ct, scanIv: scan.iv } : {}), pseudonymHmac: await joinKey(row), pseudonymVersion: 2 as const };
  return encryptSubmission(keyed, key);
}

/** One paper after another: an entry can hold every scan of an exam. */
async function submissionsFrom(entryId: string, rows: SubmissionWire[], key: CryptoKey): Promise<SubmissionRecord[]> {
  const out: SubmissionRecord[] = [];
  for (const row of rows) out.push(await submissionFrom(entryId, row, key)); // NOSONAR: see above
  return out;
}

async function rowsFrom(entry: EntryResults, key: CryptoKey): Promise<LocalTrashRecord['rows']> {
  const students = await Promise.all(entry.students.map((s) => decryptStudent(mapApiToStudentRecord(s, s.exam_id), key)));
  const scores = await Promise.all(entry.scores.map((s) => decryptScore(scoreFromApi(s), key)));
  const reviews = await Promise.all(entry.reviews.map((r) => decryptReview(reviewFromApi(r), key)));
  const rows: LocalTrashRecord['rows'] = {
    examStudents: await Promise.all(readable(students).map(async (s) => encryptStudent(await asKeyed(s), key))),
    submissions: await submissionsFrom(entry.id, entry.submissions, key),
    exerciseScores: await Promise.all(readable(scores).map((s) => encryptScore(s, key))),
    gradingReviews: await Promise.all(readable(reviews).map((r) => encryptReview(r, key))),
    // Course rows keep their seal, as in the move: same key and row-bound AAD on both sides.
    courseDetails: entry.course_details.map((c): CourseRecord => ({ id: c.id, title: '', ...sealedFields({ ...c, key_id_b64: c.key_id_b64 ?? '' }) })),
    rosterStudents: (entry.roster_students as ItemApi[]).map(mapApiToRosterStudent),
    courseEnrolments: (entry.enrolments as EnrolmentApi[]).map(mapApiToEnrolment),
    gradeItems: (entry.grade_items as ItemApi[]).map(mapApiToGradeItem),
    gradeEntries: (entry.grade_entries as EntryApi[]).map(mapApiToGradeEntry),
    participationNotes: (entry.participation_notes as NoteApi[]).map(mapApiToParticipationNote),
  };
  return Object.fromEntries(Object.entries(rows).filter(([, list]) => list.length > 0)) as LocalTrashRecord['rows'];
}

/** The server entry as an entry of this browser's trash: same id, group and dates, so a repeated takeover never doubles it nor extends its days. */
async function localEntry(entry: EntryResults, key: CryptoKey): Promise<LocalTrashRecord> {
  const rows = await rowsFrom(entry, key);
  const cleared = await submissionsFrom(entry.id, entry.cleared, key);
  const about = entry.pseudonym_hmac && entry.exam_id ? { examId: entry.exam_id, pseudonymHmac: entry.pseudonym_hmac, pseudonymVersion: entry.pseudonym_version === 2 ? (2 as const) : (1 as const) } : null;
  const papers = new Set([...(rows.submissions ?? []), ...cleared].map((s) => s.id).concat((rows.exerciseScores ?? []).map((s) => s.submissionId)));
  return {
    id: entry.id,
    groupId: entry.group_id,
    kind: entry.kind as LocalTrashRecord['kind'],
    ...(entry.exam_id ? { examId: entry.exam_id } : {}),
    ...(entry.course_title ? { courseTitle: entry.course_title } : {}),
    ...(entry.exercise_name ? { exerciseName: entry.exercise_name } : {}),
    ...(about ? { pseudonymHmac: await joinKey(about) } : {}),
    ...(about && papers.size === 1 ? { submissionId: [...papers][0] } : {}),
    deletedAt: new Date(entry.deleted_at).toISOString(),
    purgeAfter: new Date(entry.purge_after).toISOString(),
    rows,
    ...(cleared.length ? { cleared } : {}),
  };
}

const sizes = (entry: LocalTrashRecord) =>
  JSON.stringify([...Object.entries(entry.rows).map(([table, list]) => [table, list.length]), ['cleared', entry.cleared?.length ?? 0]]);

/** True when IndexedDB returns the entry with every row and every scan and annotation byte. */
async function arrived(sent: LocalTrashRecord): Promise<boolean> {
  const stored = await db.trash.get(sent.id);
  if (!stored || sizes(stored) !== sizes(sent)) return false;
  const bytes = (entry: LocalTrashRecord) =>
    [...(entry.rows.submissions ?? []), ...(entry.cleared ?? [])].map((s) => `${s.id}:${s.scanCt?.byteLength ?? 0}:${s.annotationCt?.byteLength ?? 0}`).join();
  return bytes(stored) === bytes(sent);
}

export interface TrashTakeOver {
  /** Entries this browser now holds, read back from storage: the only ones the server may erase. */
  taken: string[];
  /** Entries that stay on the server for their remaining days (unreadable, no space, connection lost). */
  left: number;
}

/** Copies every server trash entry with results into this browser's trash. @throws when the list cannot be read, before anything is erased. */
export async function takeOverServerTrash(): Promise<TrashTakeOver> {
  const key = get(sessionStore).sessionKey;
  if (!key) throw new Error('The session is locked.');
  const result: TrashTakeOver = { taken: [], left: 0 };
  for (const id of await listServerTrashResults()) {
    try {
      const entry = await localEntry(await getServerTrashResults(id), key); // NOSONAR: one entry at a time keeps memory bounded
      await db.trash.put(entry); // NOSONAR: as above
      if (await arrived(entry)) result.taken.push(id); // NOSONAR: as above
      else result.left += 1;
    } catch (err) {
      // Restored or erased on another device meanwhile: nothing left to take.
      if (errorStatus(err) === 404) continue;
      console.warn('[trash] An entry stays in the server trash:', err);
      result.left += 1;
    }
  }
  return result;
}
