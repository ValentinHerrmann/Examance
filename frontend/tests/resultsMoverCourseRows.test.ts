import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api/client', async () => (await import('./helpers/fakeServer')).clientModule);

import { fakeServer } from './helpers/fakeServer';
import { clearAllTables, db } from '../src/lib/db/db';
import { deleteOldCopy, moveResults, MoveVerificationError } from '../src/lib/services/resultsMover';
import { offlineQueue } from '../src/lib/services/offlineQueue';
import { sessionStore } from '../src/lib/stores/session';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';
import { hkdfMasterKey } from './helpers/keys';
import { decryptGradeEntry, encryptGradeEntry } from '../src/lib/db/dbEncryption';
import { mapApiToGradeEntry } from '../src/lib/repositories/sealedMapping';
import { isUnconfirmedAgentEntry } from '../src/lib/gradebook/agentGrades';

// Course rows skipped by the move (their course is gone on the server) exist nowhere else: deleting the old copy must keep them (#474).
const mockStorage: Record<string, string> = {};
globalThis.localStorage = {
  getItem: (k: string) => mockStorage[k] ?? null,
  setItem: (k: string, v: string) => { mockStorage[k] = v; },
  removeItem: (k: string) => { delete mockStorage[k]; },
  clear: () => { for (const k of Object.keys(mockStorage)) delete mockStorage[k]; },
  length: 0,
  key: () => null,
};

let seal = 0;
const sealed = () => ({ payloadCt: new Uint8Array(32).fill(++seal), payloadIv: new Uint8Array(12).fill(seal) });
const ids = async (table: { toArray(): Promise<{ id: string }[]> }) => (await table.toArray()).map((r) => r.id).sort((a, b) => a.localeCompare(b));

describe('the results move and course rows (#474)', () => {
  beforeEach(async () => {
    await clearAllTables();
    offlineQueue.set([]);
    fakeServer.reset();
    const key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(9), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
  });

  it('deleting the old copy keeps the course rows the move skipped', async () => {
    fakeServer.state.storageMode = 'hybrid';
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    fakeServer.state.courses.set('live', { id: 'live', title: 'Live', archived_at: null, details: null, created_at: '', updated_at: '' });
    await db.courseDetails.bulkPut([{ id: 'live', title: '', ...sealed() }, { id: 'gone', title: '', ...sealed() }]);
    await db.rosterStudents.bulkPut([{ id: 's-live', ...sealed() }, { id: 's-gone', ...sealed() }]);
    await db.courseEnrolments.bulkPut([
      { id: 'e-live', courseId: 'live', studentId: 's-live', ...sealed() },
      { id: 'e-gone', courseId: 'gone', studentId: 's-gone', ...sealed() },
    ]);
    await db.gradeItems.bulkPut([{ id: 'i-live', courseId: 'live', ...sealed() }, { id: 'i-gone', courseId: 'gone', ...sealed() }]);
    await db.gradeEntries.bulkPut([
      { id: 'g-live', itemId: 'i-live', studentId: 's-live', ...sealed() },
      { id: 'g-gone', itemId: 'i-gone', studentId: 's-gone', ...sealed() },
    ]);
    await db.participationNotes.bulkPut([
      { id: 'n-live', courseId: 'live', studentId: 's-live', ...sealed() },
      { id: 'n-gone', courseId: 'gone', studentId: 's-gone', ...sealed() },
    ] as never[]);

    const result = await moveResults('hybrid', 'all-server');
    await deleteOldCopy('to-server', result.movedExams, result.movedCourseRows);

    expect(await ids(db.courseDetails)).toEqual(['gone']);
    expect(await ids(db.courseEnrolments)).toEqual(['e-gone']);
    expect(await ids(db.gradeItems)).toEqual(['i-gone']);
    expect(await ids(db.gradeEntries)).toEqual(['g-gone']);
    expect(await ids(db.participationNotes)).toEqual(['n-gone']);
    // Both students reached the server; the one a kept row points at stays here too.
    expect(await ids(db.rosterStudents)).toEqual(['s-gone']);
  });

  it('without the moved course rows, deleting the old copy clears none of them', async () => {
    await db.rosterStudents.put({ id: 's-1', ...sealed() });
    await deleteOldCopy('to-server', []);
    expect(await ids(db.rosterStudents)).toEqual(['s-1']);
  });

  it('a move into this browser verifies grades by id, not by count', async () => {
    fakeServer.state.storageMode = 'all-server';
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
    const toApi = (r: { payloadCt: Uint8Array; payloadIv: Uint8Array }) => ({
      payload_ciphertext_b64: btoa(String.fromCodePoint(...r.payloadCt)),
      payload_iv_b64: btoa(String.fromCodePoint(...r.payloadIv)),
      key_id_b64: btoa('\0'.repeat(16)),
    });
    fakeServer.state.gradeItems.set('i-1', { id: 'i-1', course_id: 'c', ...toApi(sealed()) });
    fakeServer.state.gradeEntries.set('g-server', { id: 'g-server', item_id: 'i-1', student_id: 's', ...toApi(sealed()) });
    // A grade already here keeps the count up while the server's grade never lands.
    await db.gradeEntries.put({ id: 'g-old', itemId: 'i-1', studentId: 's', ...sealed() });
    const realPut = db.gradeEntries.bulkPut.bind(db.gradeEntries);
    const spy = vi.spyOn(db.gradeEntries, 'bulkPut').mockImplementation((rows: any) => realPut((rows as { id: string }[]).filter((r) => r.id !== 'g-server') as never));

    await expect(moveResults('all-server', 'hybrid')).rejects.toBeInstanceOf(MoveVerificationError);
    expect(fakeServer.state.storageMode).toBe('all-server');
    spy.mockRestore();
  });

  it('a grade an agent token wrote last stays an open suggestion when moved to the server', async () => {
    const key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(9), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    fakeServer.state.storageMode = 'hybrid';
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    fakeServer.state.courses.set('live', { id: 'live', title: 'Live', archived_at: null, details: null, created_at: '', updated_at: '' });
    await db.rosterStudents.put({ id: 's', ...sealed() });
    await db.gradeItems.put({ id: 'i', courseId: 'live', ...sealed() });
    // As the move into this browser stored it: the server's record beside the sealed grade.
    await db.gradeEntries.put({ ...(await encryptGradeEntry({ id: 'g', itemId: 'i', studentId: 's', value: 2 }, key)), agentTokenAt: '2026-12-23T10:00:00Z' });

    await moveResults('hybrid', 'all-server');

    const arrived = await decryptGradeEntry(mapApiToGradeEntry(fakeServer.state.gradeEntries.get('g') as never), key);
    expect(arrived.value).toBe(2);
    expect(isUnconfirmedAgentEntry(arrived)).toBe(true);
  });
});
