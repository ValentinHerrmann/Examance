import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api/client', async () => (await import('./helpers/fakeServer')).clientModule);
// Without the re-key after the move, so only the move's own write is checked.
vi.mock('../src/lib/services/pseudonymRekey', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/services/pseudonymRekey')>()),
  rekeyWhereResultsLive: vi.fn(async () => false),
}));

import { fakeServer } from './helpers/fakeServer';
import { clearAllTables, db } from '../src/lib/db/db';
import { decryptStudent, encryptStudent } from '../src/lib/db/dbEncryption';
import type { StudentRecord } from '../src/lib/db/schema';
import { keyFromRaw } from '../src/lib/crypto/pseudonymKey';
import { moveResults, serverResultWriters } from '../src/lib/services/resultsMover';
import { offlineQueue } from '../src/lib/services/offlineQueue';
import { sessionStore } from '../src/lib/stores/session';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';
import { hkdfMasterKey } from './helpers/keys';

const EXAM = 'exam-twins';
const RAW = 'student-uuid-9';
const student = (pseudonymHmac: string, over: Partial<StudentRecord> = {}): StudentRecord => ({
  examId: EXAM,
  pseudonymHmac,
  piiCt: new Uint8Array(0),
  piiIv: new Uint8Array(12),
  ...over,
});

describe('moving results into the browser keeps one row per student (F08 #15)', () => {
  let key: CryptoKey;

  beforeEach(async () => {
    await clearAllTables();
    offlineQueue.set([]);
    fakeServer.reset();
    fakeServer.state.exams.set(EXAM, { id: EXAM, title: 'Twins', created_at: '', pseudonym_version: 2 });
    key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(3), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
    fakeServer.state.storageMode = 'all-server';
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
  });

  it('replaces a version-1 row of the same student and keeps the fields only it held', async () => {
    const keyed = await keyFromRaw(EXAM, RAW);
    await serverResultWriters.student(EXAM, student(keyed, { pseudonymVersion: 2, studentName: 'Dora' }), key);
    await db.examStudents.put(await encryptStudent(student(RAW, { pseudonymVersion: 1, studentName: 'Old', email: 'dora@example.org' }), key));

    await moveResults('all-server', 'hybrid');

    const rows = await db.examStudents.toArray();
    expect(rows.map((r) => [r.pseudonymHmac, r.pseudonymVersion])).toEqual([[keyed, 2]]);
    expect(await decryptStudent(rows[0], key)).toMatchObject({ studentName: 'Dora', email: 'dora@example.org' });
  });
});
