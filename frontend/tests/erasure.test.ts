// @vitest-environment jsdom
import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get, writable } from 'svelte/store';

vi.mock('../src/lib/api/client', async () => (await import('./helpers/fakeServer')).clientModule);
vi.mock('../src/lib/stores/session', async (orig) => ({ ...(await orig<object>()), isUnlocked: writable(true), isAuthenticated: writable(true) }));

const { fakeServer, clientModule, ApiError } = await import('./helpers/fakeServer');
const { hkdfMasterKey } = await import('./helpers/keys');
const { keyFromRaw } = await import('../src/lib/crypto/pseudonymKey');
const { clearAllTables, db } = await import('../src/lib/db/db');
const { eraseStudent } = await import('../src/lib/gdpr/erasure');
const { enqueueRequest, flushOfflineQueue, offlineQueue } = await import('../src/lib/services/offlineQueue');
const { sessionStore } = await import('../src/lib/stores/session');
const { storagePolicyStore } = await import('../src/lib/stores/storagePolicy');
const { workspaceIdStore, workspaceStatusStore } = await import('../src/lib/stores/workspaceState');

const EXAM = 'exam-1';
const offline = () => new ApiError(0, 'ERR_NETWORK', 'offline');

describe('erasing a student', () => {
  let anna: string;
  let ben: string;
  const who = () => ({ examId: EXAM, pseudonymHmac: anna, pseudonymVersion: 2 as const });
  const student = (pseudonym: string) => ({ examId: EXAM, pseudonymHmac: pseudonym, pseudonymVersion: 2 as const, piiCt: new Uint8Array(), piiIv: new Uint8Array(12) });

  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearAllTables();
    offlineQueue.set([]);
    fakeServer.reset();
    const key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(7), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
    [anna, ben] = await Promise.all([keyFromRaw(EXAM, 'anna'), keyFromRaw(EXAM, 'ben')]);
    workspaceIdStore.set('w');
    workspaceStatusStore.set({ state: 'ok' });
    // The opened workspace replays by itself; that run must not meet the entries of the test.
    await flushOfflineQueue();
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
    fakeServer.state.exams.set(EXAM, { id: EXAM, title: 'T', created_at: '' });
  });

  it('is not undone by writes that waited behind an open question', async () => {
    fakeServer.state.students.set(EXAM, [{ pseudonym_hmac: anna, exam_id: EXAM }, { pseudonym_hmac: ben, exam_id: EXAM }]);
    // The teacher left a conflict for later: everything behind it waits although the connection is fine.
    offlineQueue.set([{ id: 'asked', url: `/exams/${EXAM}`, method: 'PATCH', body: {}, timestamp: 1, workspaceId: 'w', awaitingDecision: true }]);
    enqueueRequest(`/exams/${EXAM}/students`, 'POST', { pseudonym_hmac: anna });
    enqueueRequest(`/exams/${EXAM}/submissions`, 'POST', { id: 'late', pseudonym_hmac: anna });
    enqueueRequest(`/exams/${EXAM}/submissions/late/scores`, 'PUT', { scores: [] });
    enqueueRequest(`/exams/${EXAM}/submissions`, 'POST', { id: 'bens', pseudonym_hmac: ben });

    expect((await eraseStudent(who())).status).toBe('erased');
    expect(get(offlineQueue).map((r) => r.id === 'asked' || (r.body as { id: string }).id)).toEqual([true, 'bens']);
    offlineQueue.update((q) => q.filter((r) => r.id !== 'asked'));
    await flushOfflineQueue();
    expect(fakeServer.state.students.get(EXAM)?.map((s) => s.pseudonym_hmac)).toEqual([ben]);
    expect(fakeServer.state.submissions.get(EXAM)?.map((s) => s.id)).toEqual(['bens']);
  });

  it('says it is pending while its own delete waits for the connection, and that delete still runs', async () => {
    fakeServer.state.students.set(EXAM, [{ pseudonym_hmac: anna, exam_id: EXAM }]);
    const broken = vi.spyOn(clientModule.api, 'delete').mockRejectedValue(offline());
    // A dropped write must not hide the queued delete from the answer.
    enqueueRequest(`/exams/${EXAM}/students`, 'POST', { pseudonym_hmac: anna });
    expect((await eraseStudent(who())).status).toBe('pending');
    expect(get(offlineQueue).map((r) => `${r.method} ${r.url}`)).toEqual([`DELETE /exams/${EXAM}/students/${anna}?permanent=true`]);
    // Announced as an erasure, also when it runs later.
    expect(get(offlineQueue)[0].headers).toEqual({ 'X-Results-Write': 'erasure' });
    broken.mockRestore();
    await flushOfflineQueue();
    expect(fakeServer.state.students.get(EXAM)).toEqual([]);
  });

  it('in hybrid leaves everything in place when the server cannot end the links, so it can be repeated', async () => {
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    await db.examStudents.bulkAdd([student(anna), student(ben)] as never);
    const broken = vi.spyOn(clientModule.api, 'delete').mockRejectedValue(offline());
    await expect(eraseStudent(who())).rejects.toThrow('offline');
    expect(await db.examStudents.count()).toBe(2);
    expect(await db.auditLog.count()).toBe(0);
    broken.mockResolvedValue(undefined);
    expect((await eraseStudent(who())).status).toBe('erased');
    expect(broken).toHaveBeenCalledWith(`/exams/${EXAM}/students/${anna}?permanent=true`, expect.anything());
    expect((await db.examStudents.toArray()).map((s) => s.pseudonymHmac)).toEqual([ben]);
  });

  it('reaches entries of this browser\'s trash that hold only scores, and keeps the others in them', async () => {
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    const days = { deletedAt: new Date().toISOString(), purgeAfter: new Date(Date.now() + 86_400_000).toISOString() };
    const score = (submissionId: string) => ({ id: `x-${submissionId}`, submissionId, exerciseId: 'ex' });
    await db.trash.bulkPut([
      { id: 'exercise', groupId: 'g1', kind: 'exercise', ...days, rows: { exerciseScores: [score('anna-live'), score('anna-gone'), score('bens')] } },
      { id: 'scores', groupId: 'g2', kind: 'scores', examId: EXAM, pseudonymHmac: anna, submissionId: 'anna-gone', ...days, rows: { exerciseScores: [score('anna-gone')] } },
      { id: 'paper', groupId: 'g3', kind: 'submission', examId: EXAM, pseudonymHmac: anna, submissionId: 'anna-gone', ...days, rows: { submissions: [{ id: 'anna-gone', examId: EXAM, pseudonymHmac: anna, pseudonymVersion: 2, createdAt: '' }] } },
      { id: 'other-exam', groupId: 'g4', kind: 'scores', examId: 'exam-2', pseudonymHmac: 'x', submissionId: 'other', ...days, rows: { exerciseScores: [score('other')] } },
    ]);
    await db.examStudents.add(student(anna) as never);
    await db.submissions.add({ id: 'anna-live', examId: EXAM, pseudonymHmac: anna, pseudonymVersion: 2, createdAt: '' });
    await eraseStudent(who());
    const left = await db.trash.toArray();
    expect(left.map((e) => [e.id, e.rows.exerciseScores?.map((s) => s.submissionId)])).toEqual([['exercise', ['bens']], ['other-exam', ['other']]]);
  });
});
