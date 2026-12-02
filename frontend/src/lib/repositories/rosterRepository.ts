/** Courses, persistent students and enrolments (issue #374, docs/dev/courses.md). Course titles always live on the server; details, students and enrolments follow the results mode like exam students: the server in `all-server`, this browser (`db.courseDetails`, `db.rosterStudents`, `db.courseEnrolments`) in `hybrid`. The only reader and writer of those rows. */
import { api } from '#lib/api/client';
import { base64ToUint8Array, uint8ArrayToBase64 } from '#lib/crypto/aesGcm';
import { db } from '#lib/db/db';
import {
  decryptCourse,
  decryptEnrolment,
  decryptRosterStudent,
  encryptCourse,
  encryptEnrolment,
  encryptRosterStudent,
} from '#lib/db/dbEncryption';
import type { CourseRecord, EnrolmentRecord, RosterStudentRecord } from '#lib/db/schema';
import { currentKeyId } from '#lib/services/keyEnvelopeService';
import { enqueueOrThrow } from '#lib/services/offlineQueue';
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import { deleteUrl, trashHeaders, type DeleteOptions } from '#lib/trash/group';
import { captureLocal } from '#lib/trash/localTrash';

interface SealedApi {
  payload_ciphertext_b64: string;
  payload_iv_b64: string;
  key_id_b64: string;
}

interface CourseApi {
  id: string;
  title: string;
  archived_at?: string | null;
  created_at?: string;
  details?: SealedApi | null;
}

interface StudentApi extends SealedApi {
  id: string;
  updated_at?: string;
}

interface EnrolmentApi extends SealedApi {
  id: string;
  course_id: string;
  student_id: string;
  updated_at?: string;
}

/** A sealed record's payload as the API carries it. */
export function sealedApi(record: { payloadCt?: Uint8Array; payloadIv?: Uint8Array }): SealedApi {
  if (!record.payloadCt || !record.payloadIv) throw new Error('Record is not sealed.');
  return {
    payload_ciphertext_b64: uint8ArrayToBase64(record.payloadCt),
    payload_iv_b64: uint8ArrayToBase64(record.payloadIv),
    key_id_b64: uint8ArrayToBase64(currentKeyId()),
  };
}

function sealedFields(row: SealedApi | null | undefined): { payloadCt?: Uint8Array; payloadIv?: Uint8Array } {
  if (!row) return {};
  return { payloadCt: base64ToUint8Array(row.payload_ciphertext_b64), payloadIv: base64ToUint8Array(row.payload_iv_b64) };
}

export function mapApiToCourse(row: CourseApi): CourseRecord {
  return { id: row.id, title: row.title, archivedAt: row.archived_at ?? null, createdAt: row.created_at, ...sealedFields(row.details) };
}

export function mapApiToRosterStudent(row: StudentApi): RosterStudentRecord {
  return { id: row.id, updatedAt: row.updated_at, ...sealedFields(row) };
}

export function mapApiToEnrolment(row: EnrolmentApi): EnrolmentRecord {
  return { id: row.id, courseId: row.course_id, studentId: row.student_id, updatedAt: row.updated_at, ...sealedFields(row) };
}

/** A write to the server that the offline queue may replay. */
async function send(method: 'PUT' | 'PATCH', url: string, body: unknown): Promise<void> {
  try {
    if (method === 'PUT') await api.put(url, body, { silentError: true });
    else await api.patch(url, body, { silentError: true });
  } catch (err) {
    enqueueOrThrow(err, url, method, body);
  }
}

async function remove(url: string, opts: DeleteOptions): Promise<void> {
  const path = deleteUrl(url, opts);
  const headers = trashHeaders(opts);
  try {
    await api.delete(path, { silentError: true, headers });
  } catch (err) {
    enqueueOrThrow(err, path, 'DELETE', undefined, headers);
  }
}

export const courseRepository = {
  /** Every course with its details opened; a failed read throws (never an empty list). */
  async getAll(key: CryptoKey | null): Promise<CourseRecord[]> {
    const rows = (await api.get<CourseApi[]>('/courses', { silentError: true })).map(mapApiToCourse);
    if (!resultsAreLocal()) return Promise.all(rows.map((c) => decryptCourse(c, key)));
    const local = new Map((await db.courseDetails.toArray()).map((d) => [d.id, d]));
    return Promise.all(
      rows.map((c) => {
        const details = local.get(c.id);
        return decryptCourse({ ...c, payloadCt: details?.payloadCt, payloadIv: details?.payloadIv }, key);
      })
    );
  },

  /** Creates (`isNew`) or updates a course; the details go where the results live. */
  async save(course: CourseRecord, key: CryptoKey | null, opts: { isNew?: boolean } = {}): Promise<void> {
    const sealed = await encryptCourse(course, key);
    const local = resultsAreLocal();
    const plain = { title: course.title.trim(), archived: !!course.archivedAt };
    const details = local ? undefined : sealedApi(sealed);
    // Create-only on the server (409 for a known id), so it is never queued: a new course needs the connection.
    if (opts.isNew) await api.post('/courses', { id: course.id, ...plain, ...(details ? { details } : {}) });
    else await send('PATCH', `/courses/${course.id}`, { ...plain, ...(details ? { details } : {}) });
    if (local) await db.courseDetails.put({ id: course.id, title: '', payloadCt: sealed.payloadCt, payloadIv: sealed.payloadIv });
  },

  /** Deletes a course with its enrolments (trash unless permanent); students and exams stay. */
  async delete(courseId: string, opts: DeleteOptions = {}): Promise<void> {
    if (resultsAreLocal()) {
      const details = await db.courseDetails.where('id').equals(courseId).toArray();
      const enrolments = await db.courseEnrolments.where('courseId').equals(courseId).toArray();
      await captureLocal(opts, { kind: 'course', rows: { courseDetails: details, courseEnrolments: enrolments } });
      await db.transaction('rw', db.courseDetails, db.courseEnrolments, async () => {
        await db.courseDetails.delete(courseId);
        await db.courseEnrolments.bulkDelete(enrolments.map((e) => e.id));
      });
    }
    await remove(`/courses/${courseId}`, opts);
  },
};

export const rosterStudentRepository = {
  async getAll(key: CryptoKey | null): Promise<RosterStudentRecord[]> {
    const rows = resultsAreLocal()
      ? await db.rosterStudents.toArray()
      : (await api.get<StudentApi[]>('/roster/students', { silentError: true })).map(mapApiToRosterStudent);
    return Promise.all(rows.map((s) => decryptRosterStudent(s, key)));
  },

  /** Replaces the whole sealed record: callers merge onto the stored row first. */
  async save(student: RosterStudentRecord, key: CryptoKey | null): Promise<void> {
    const sealed = await encryptRosterStudent({ ...student, updatedAt: new Date().toISOString() }, key);
    if (resultsAreLocal()) await db.rosterStudents.put(sealed);
    else await send('PUT', `/roster/students/${student.id}`, sealedApi(sealed));
  },

  /** Deletes a persistent student with every enrolment; exam rows copied from them stay. */
  async delete(studentId: string, opts: DeleteOptions = {}): Promise<void> {
    if (resultsAreLocal()) {
      const rows = await db.rosterStudents.where('id').equals(studentId).toArray();
      const enrolments = await db.courseEnrolments.where('studentId').equals(studentId).toArray();
      await captureLocal(opts, { kind: 'roster_student', rows: { rosterStudents: rows, courseEnrolments: enrolments } });
      await db.transaction('rw', db.rosterStudents, db.courseEnrolments, async () => {
        await db.rosterStudents.delete(studentId);
        await db.courseEnrolments.bulkDelete(enrolments.map((e) => e.id));
      });
      return;
    }
    await remove(`/roster/students/${studentId}`, opts);
  },
};

export const enrolmentRepository = {
  async getAll(key: CryptoKey | null): Promise<EnrolmentRecord[]> {
    const rows = resultsAreLocal()
      ? await db.courseEnrolments.toArray()
      : (await api.get<EnrolmentApi[]>('/roster/enrolments', { silentError: true })).map(mapApiToEnrolment);
    return Promise.all(rows.map((e) => decryptEnrolment(e, key)));
  },

  async save(enrolment: EnrolmentRecord, key: CryptoKey | null): Promise<void> {
    const sealed = await encryptEnrolment({ ...enrolment, updatedAt: new Date().toISOString() }, key);
    if (resultsAreLocal()) await db.courseEnrolments.put(sealed);
    else await send('PUT', `/roster/enrolments/${enrolment.id}`, { ...sealedApi(sealed), course_id: enrolment.courseId, student_id: enrolment.studentId });
  },

  async delete(enrolmentId: string, opts: DeleteOptions = {}): Promise<void> {
    if (resultsAreLocal()) {
      const rows = await db.courseEnrolments.where('id').equals(enrolmentId).toArray();
      await captureLocal(opts, { kind: 'enrolment', rows: { courseEnrolments: rows } });
      await db.courseEnrolments.delete(enrolmentId);
      return;
    }
    await remove(`/roster/enrolments/${enrolmentId}`, opts);
  },
};

/** Server-side writers used only by `services/resultsMover.ts` (sealed rows as stored, nothing re-encrypted). */
export const rosterServerWriters = {
  async courseDetails(row: CourseRecord): Promise<void> {
    await api.patch(`/courses/${row.id}`, { details: sealedApi(row) }, { silentError: true });
  },
  async student(row: RosterStudentRecord): Promise<void> {
    await api.put(`/roster/students/${row.id}`, sealedApi(row), { silentError: true });
  },
  async enrolment(row: EnrolmentRecord): Promise<void> {
    await api.put(`/roster/enrolments/${row.id}`, { ...sealedApi(row), course_id: row.courseId, student_id: row.studentId }, { silentError: true });
  },
};

/** Raw server reads for the mover (still sealed). */
export const rosterServerReads = {
  courses: async () => (await api.get<CourseApi[]>('/courses', { silentError: true })).map(mapApiToCourse),
  students: async () => (await api.get<StudentApi[]>('/roster/students', { silentError: true })).map(mapApiToRosterStudent),
  enrolments: async () => (await api.get<EnrolmentApi[]>('/roster/enrolments', { silentError: true })).map(mapApiToEnrolment),
};
