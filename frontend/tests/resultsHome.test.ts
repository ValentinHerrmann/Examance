import 'fake-indexeddb/auto'; // In-memory IndexedDB: must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api/client', async () => (await import('./helpers/fakeServer')).clientModule);

import { fakeServer } from './helpers/fakeServer';
import { clearAllTables, db } from '../src/lib/db/db';
import { encryptReview, encryptScore, encryptStudent } from '../src/lib/db/dbEncryption';
import type { ExerciseScoreRecord, GradingReviewRecord, StudentRecord } from '../src/lib/db/schema';
import { keyFromRaw } from '../src/lib/crypto/pseudonymKey';
import { moveResults, serverResultWriters } from '../src/lib/services/resultsMover';
import { finishModeSwitch } from '../src/lib/services/storageModeSwitch';
import { offlineQueue } from '../src/lib/services/offlineQueue';
import { sessionStore } from '../src/lib/stores/session';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';
import { hkdfMasterKey } from './helpers/keys';

const mockStorage: Record<string, string> = {};
globalThis.localStorage = {
  getItem: (k: string) => mockStorage[k] ?? null,
  setItem: (k: string, v: string) => { mockStorage[k] = v; },
  removeItem: (k: string) => { delete mockStorage[k]; },
  clear: () => { for (const k of Object.keys(mockStorage)) delete mockStorage[k]; },
  length: 0,
  key: () => null,
};

const EXAM = 'e-1';
let seal = 0;
const sealed = () => ({ payloadCt: new Uint8Array(32).fill(++seal), payloadIv: new Uint8Array(12).fill(seal) });
const student = (pseudonymHmac: string): StudentRecord => ({ examId: EXAM, pseudonymHmac, pseudonymVersion: 2, studentName: 'Dora', piiCt: new Uint8Array(0), piiIv: new Uint8Array(12) });

// The fake server refuses a hybrid account's results like the real one (docs/dev/storage_modes.md).
describe('moving the results of a hybrid account to the server', () => {
  let key: CryptoKey;
  let hmac: string;

  beforeEach(async () => {
    await clearAllTables();
    offlineQueue.set([]);
    fakeServer.reset();
    finishModeSwitch();
    key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(5), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
    fakeServer.state.storageMode = 'hybrid';
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    // Version 1 on the server, so the move re-keys it too.
    fakeServer.state.exams.set(EXAM, { id: EXAM, title: 'Test', created_at: '', pseudonym_version: 1 });
    fakeServer.state.exercises.set('x-1', { id: 'x-1', name: 'A' });
    fakeServer.state.links.set(EXAM, [{ exercise_id: 'x-1' }]);
    fakeServer.state.courses.set('c', { id: 'c', title: 'C', archived_at: null, details: null, created_at: '', updated_at: '' });

    hmac = await keyFromRaw(EXAM, 'raw-1');
    await db.examStudents.put(await encryptStudent(student(hmac), key));
    await db.submissions.put({ id: 's-1', examId: EXAM, pseudonymHmac: hmac, pseudonymVersion: 2, createdAt: '2026-11-20T00:00:00Z' });
    await db.exerciseScores.put(await encryptScore({ id: 'r-1', submissionId: 's-1', exerciseId: 'x-1', score: 2 } as ExerciseScoreRecord, key));
    await db.gradingReviews.put(await encryptReview({ id: 'v-1', submissionId: 's-1', items: [] } as unknown as GradingReviewRecord, key));
    await db.courseDetails.put({ id: 'c', title: '', ...sealed() });
    await db.rosterStudents.put({ id: 'p', ...sealed() });
    await db.courseEnrolments.put({ id: 'm', courseId: 'c', studentId: 'p', ...sealed() });
    await db.gradeItems.put({ id: 'i', courseId: 'c', ...sealed() });
    await db.gradeEntries.put({ id: 'g', itemId: 'i', studentId: 'p', ...sealed() });
    await db.participationNotes.put({ id: 'n', courseId: 'c', studentId: 'p', ...sealed() } as never);
  });

  const EVERY_KIND = [
    'PATCH /courses/c', 'PUT /roster/students/p', 'PUT /roster/enrolments/m', 'PUT /gradebook/items/i', 'PUT /gradebook/entries/g',
    'PUT /participation/notes/n', `POST /exams/${EXAM}/pseudonyms/rekey`, `POST /exams/${EXAM}/students`, `POST /exams/${EXAM}/submissions`,
    `PUT /exams/${EXAM}/submissions/s-1/scores`, `PUT /exams/${EXAM}/submissions/s-1/grading-review`,
  ];

  it('announces every write, so each kind arrives', async () => {
    const result = await moveResults('hybrid', 'all-server');
    expect(fakeServer.announced).toEqual(EVERY_KIND);
    expect(result).toMatchObject({ students: 1, submissions: 1, scores: 1, movedExams: [EXAM] });
    expect(fakeServer.state.storageMode).toBe('all-server');
  });

  it('can be interrupted at any write and run again without losing or doubling a row', async () => {
    // The re-key needs one run only, so the later runs have one write less.
    for (let writes = 1; writes < EVERY_KIND.length; writes++) {
      fakeServer.cutAfter = writes;
      await expect(moveResults('hybrid', 'all-server')).rejects.toThrow('The connection broke.');
      expect(fakeServer.state.storageMode).toBe('hybrid');
      expect([await db.examStudents.count(), await db.submissions.count(), await db.exerciseScores.count()]).toEqual([1, 1, 1]);
    }
    fakeServer.cutAfter = Infinity;
    const result = await moveResults('hybrid', 'all-server');
    expect(result).toMatchObject({ students: 1, submissions: 1, scores: 1 });
  });

  it('a write that announces nothing (an archive import, an older web app) is refused and leaves the local rows alone', async () => {
    await expect(serverResultWriters.student(EXAM, student(hmac), key)).rejects.toMatchObject({ status: 503, code: 'ERR_RESULTS_IN_BROWSER' });
    expect(fakeServer.announced).toEqual([]);
    expect(await db.examStudents.count()).toBe(1);
  });
});
