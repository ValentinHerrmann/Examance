/** Courses, persistent students and enrolments (issue #374, docs/dev/courses.md). Course titles always live on the server; details, students and enrolments follow the results mode like exam students: the server in `all-server`, this browser (`db.courseDetails`, `db.rosterStudents`, `db.courseEnrolments`) in `hybrid`. The only reader and writer of those rows. */
import { api } from '#lib/api/client';
import { revokeRosterStudentSheetShares } from '#lib/api/resultShares';
import { rosterShareKey } from '#lib/crypto/stickerKey';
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
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import type { DeleteOptions } from '#lib/trash/group';
import { serverDelete, serverWrite } from '#lib/repositories/serverWrite';
import { isTransientError } from '#lib/services/offlineQueue';
import { captureLocal } from '#lib/trash/localTrash';
import { seatingWithout } from '#lib/participation/seating';
import { mapApiToCourse, mapApiToEnrolment, mapApiToRosterStudent, sealedApiWith, type CourseApi, type EnrolmentApi, type SealedApi, type StudentApi } from '#lib/repositories/sealedMapping';

/** A sealed record's payload as the API carries it, under the current data-key generation. */
export const sealedApi = (record: { payloadCt?: Uint8Array; payloadIv?: Uint8Array }): SealedApi => sealedApiWith(record, currentKeyId());

const studentPath = (id: string) => `/roster/students/${id}`;
const enrolmentPath = (id: string) => `/roster/enrolments/${id}`;
const enrolmentBody = (row: EnrolmentRecord) => ({ ...sealedApi(row), course_id: row.courseId, student_id: row.studentId });

/** Raw server reads, still sealed: the repositories below and the mover (`services/resultsMover.ts`). */
export const rosterServerReads = {
  courses: async () => (await api.get<CourseApi[]>('/courses', { silentError: true })).map(mapApiToCourse),
  students: async () => (await api.get<StudentApi[]>('/roster/students', { silentError: true })).map(mapApiToRosterStudent),
  enrolments: async () => (await api.get<EnrolmentApi[]>('/roster/enrolments', { silentError: true })).map(mapApiToEnrolment),
};

/** The running read-modify-write of each course (`courseRepository.update`). */
const courseUpdates = new Map<string, Promise<CourseRecord>>();

export const courseRepository = {
  /** Every course with its details opened; a failed read throws (never an empty list). */
  async getAll(key: CryptoKey | null): Promise<CourseRecord[]> {
    const rows = await rosterServerReads.courses();
    if (!resultsAreLocal()) return Promise.all(rows.map((c) => decryptCourse(c, key)));
    const local = new Map((await db.courseDetails.toArray()).map((d) => [d.id, d]));
    return Promise.all(
      rows.map((c) => {
        const details = local.get(c.id);
        return decryptCourse({ ...c, payloadCt: details?.payloadCt, payloadIv: details?.payloadIv }, key);
      })
    );
  },

  /** One course as stored, details opened; `undefined` when the account has no such course. */
  async getById(id: string, key: CryptoKey | null): Promise<CourseRecord | undefined> {
    const row = (await rosterServerReads.courses()).find((c) => c.id === id);
    if (!row) return undefined;
    if (!resultsAreLocal()) return decryptCourse(row, key);
    const details = await db.courseDetails.get(id);
    return decryptCourse({ ...row, payloadCt: details?.payloadCt, payloadIv: details?.payloadIv }, key);
  },

  /** Read-modify-write of an existing course: re-reads the stored record and saves `change(stored)`, so a stale copy never wipes fields it did not touch (seating plans, scheme); offline it builds on *current*, so the edit still queues as before; updates of one course run one after another. */
  update(current: CourseRecord, change: (stored: CourseRecord) => CourseRecord, key: CryptoKey | null): Promise<CourseRecord> {
    const id = current.id;
    const run = (courseUpdates.get(id) ?? Promise.resolve()).catch(() => undefined).then(async () => {
      const stored = await courseRepository.getById(id, key).catch((err: unknown) => {
        if (isTransientError(err)) return current;
        throw err;
      });
      if (!stored) throw new Error('Course not found.');
      const next = change(stored);
      await courseRepository.save(next, key);
      return next;
    });
    courseUpdates.set(id, run);
    const settle = () => {
      if (courseUpdates.get(id) === run) courseUpdates.delete(id);
    };
    run.then(settle, settle);
    return run;
  },

  /** Removes *studentIds* from every seat, day change and seat name of the account's live courses (student delete and erasure), so no seat outlives the student. */
  async dropFromSeats(studentIds: readonly string[], key: CryptoKey | null): Promise<void> {
    const ids = new Set(studentIds);
    const holds = (c: CourseRecord) => JSON.stringify(seatingWithout(c, ids)) !== JSON.stringify({ seatingPlans: c.seatingPlans, seatNames: c.seatNames });
    for (const course of (await courseRepository.getAll(key)).filter((c) => !c.decryptFailed && holds(c))) {
      await courseRepository.update(course, (stored) => ({ ...stored, ...seatingWithout(stored, ids) }), key); // NOSONAR: one course at a time
    }
  },

  /** Creates (`isNew`) or replaces a course as given; edits of an existing course go through `update`. */
  async save(course: CourseRecord, key: CryptoKey | null, opts: { isNew?: boolean } = {}): Promise<void> {
    const sealed = await encryptCourse(course, key);
    const local = resultsAreLocal();
    const plain = { title: course.title.trim(), archived: !!course.archivedAt };
    const details = local ? undefined : sealedApi(sealed);
    // Create-only on the server (409 for a known id), so it is never queued: a new course needs the connection. Every caller reports the failure itself (form, rollover, import's 409 retry).
    if (opts.isNew) await api.post('/courses', { id: course.id, ...plain, ...(details ? { details } : {}) }, { silentError: true });
    else await serverWrite('PATCH', `/courses/${course.id}`, { ...plain, ...(details ? { details } : {}) });
    if (local) await db.courseDetails.put({ id: course.id, title: '', payloadCt: sealed.payloadCt, payloadIv: sealed.payloadIv });
  },

  /** Deletes a course with its enrolments, gradebook and participation notes (trash unless permanent); students and exams stay. */
  async delete(courseId: string, opts: DeleteOptions = {}): Promise<void> {
    // Server first, as examRepository: a refused delete throws before anything is gone locally.
    await serverDelete(`/courses/${courseId}`, opts);
    if (resultsAreLocal()) {
      const details = await db.courseDetails.where('id').equals(courseId).toArray();
      const enrolments = await db.courseEnrolments.where('courseId').equals(courseId).toArray();
      // The gradebook goes with its course (issue #375), as the server's foreign keys do.
      const gradeItems = await db.gradeItems.where('courseId').equals(courseId).toArray();
      const itemIds = gradeItems.map((i) => i.id);
      const gradeEntries = itemIds.length ? await db.gradeEntries.where('itemId').anyOf(itemIds).toArray() : [];
      const participationNotes = await db.participationNotes.where('courseId').equals(courseId).toArray();
      await captureLocal(opts, { kind: 'course', rows: { courseDetails: details, courseEnrolments: enrolments, gradeItems, gradeEntries, participationNotes } });
      await db.transaction('rw', [db.courseDetails, db.courseEnrolments, db.gradeItems, db.gradeEntries, db.participationNotes], async () => {
        await db.courseDetails.delete(courseId);
        await db.courseEnrolments.bulkDelete(enrolments.map((e) => e.id));
        await db.gradeEntries.bulkDelete(gradeEntries.map((e) => e.id));
        await db.gradeItems.bulkDelete(itemIds);
        await db.participationNotes.bulkDelete(participationNotes.map((n) => n.id));
      });
    }
  },
};

export const rosterStudentRepository = {
  async getAll(key: CryptoKey | null): Promise<RosterStudentRecord[]> {
    const rows = resultsAreLocal()
      ? await db.rosterStudents.toArray()
      : await rosterServerReads.students();
    return Promise.all(rows.map((s) => decryptRosterStudent(s, key)));
  },

  /** Replaces the whole sealed record: callers merge onto the stored row first. */
  async save(student: RosterStudentRecord, key: CryptoKey | null): Promise<void> {
    const sealed = await encryptRosterStudent({ ...student, updatedAt: new Date().toISOString() }, key);
    if (resultsAreLocal()) await db.rosterStudents.put(sealed);
    else await serverWrite('PUT', studentPath(student.id), sealedApi(sealed));
  },

  /** Deletes a persistent student with every enrolment, grade and participation note; exam rows copied from them stay. */
  async delete(studentId: string, opts: DeleteOptions = {}): Promise<void> {
    // In every mode: a hybrid delete never reaches the server. A GDPR erasure stops here when the links cannot be revoked; an ordinary delete goes on, since they still expire.
    const revoked = rosterShareKey(studentId).then(revokeRosterStudentSheetShares);
    if (opts.permanent) await revoked;
    else await revoked.catch((err) => console.warn('Could not revoke the student\'s sheet links:', err));
    if (resultsAreLocal()) {
      const rows = await db.rosterStudents.where('id').equals(studentId).toArray();
      const enrolments = await db.courseEnrolments.where('studentId').equals(studentId).toArray();
      const gradeEntries = await db.gradeEntries.where('studentId').equals(studentId).toArray();
      const participationNotes = await db.participationNotes.where('studentId').equals(studentId).toArray();
      await captureLocal(opts, { kind: 'roster_student', rows: { rosterStudents: rows, courseEnrolments: enrolments, gradeEntries, participationNotes } });
      await db.transaction('rw', [db.rosterStudents, db.courseEnrolments, db.gradeEntries, db.participationNotes], async () => {
        await db.rosterStudents.delete(studentId);
        await db.courseEnrolments.bulkDelete(enrolments.map((e) => e.id));
        await db.gradeEntries.bulkDelete(gradeEntries.map((e) => e.id));
        await db.participationNotes.bulkDelete(participationNotes.map((n) => n.id));
      });
      return;
    }
    await serverDelete(studentPath(studentId), opts);
  },
};

export const enrolmentRepository = {
  async getAll(key: CryptoKey | null): Promise<EnrolmentRecord[]> {
    const rows = resultsAreLocal()
      ? await db.courseEnrolments.toArray()
      : await rosterServerReads.enrolments();
    return Promise.all(rows.map((e) => decryptEnrolment(e, key)));
  },

  async save(enrolment: EnrolmentRecord, key: CryptoKey | null): Promise<void> {
    const sealed = await encryptEnrolment({ ...enrolment, updatedAt: new Date().toISOString() }, key);
    if (resultsAreLocal()) await db.courseEnrolments.put(sealed);
    else await serverWrite('PUT', enrolmentPath(enrolment.id), enrolmentBody(sealed));
  },

  async delete(enrolmentId: string, opts: DeleteOptions = {}): Promise<void> {
    if (resultsAreLocal()) {
      const rows = await db.courseEnrolments.where('id').equals(enrolmentId).toArray();
      await captureLocal(opts, { kind: 'enrolment', rows: { courseEnrolments: rows } });
      await db.courseEnrolments.delete(enrolmentId);
      return;
    }
    await serverDelete(enrolmentPath(enrolmentId), opts);
  },
};

/** Server-side writers for sealed rows as stored (nothing re-encrypted): used by `services/resultsMover.ts` and the roster erasure (`gdpr/rosterSubject.ts`). */
export const rosterServerWriters = {
  async courseDetails(row: CourseRecord, headers?: Record<string, string>): Promise<void> {
    await api.patch(`/courses/${row.id}`, { details: sealedApi(row) }, { silentError: true, headers });
  },
  async student(row: RosterStudentRecord, headers?: Record<string, string>): Promise<void> {
    await api.put(studentPath(row.id), sealedApi(row), { silentError: true, headers });
  },
  async enrolment(row: EnrolmentRecord, headers?: Record<string, string>): Promise<void> {
    await api.put(enrolmentPath(row.id), enrolmentBody(row), { silentError: true, headers });
  },
};
