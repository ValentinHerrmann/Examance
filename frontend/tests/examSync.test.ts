import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { get } from 'svelte/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { db } from '../src/lib/db/db';
import { decryptExam, encryptExam } from '../src/lib/db/dbEncryption';
import { loadExamOverview, syncExamMirror } from '../src/lib/services/examSync';
import { offlineQueue } from '../src/lib/services/offlineQueue';
import { api } from '../src/lib/api/client';
import type { ExamRecord } from '../src/lib/db/schema';

vi.mock('../src/lib/api/client', () => ({ api: { get: vi.fn() } }));
vi.mock('../src/lib/stores/session', async (importOriginal) => ({ ...(await importOriginal<object>()), isAuthenticated: (await import('svelte/store')).readable(true) }));

const exam = (id: string): ExamRecord => ({
  id,
  teacherId: 't-1',
  title: id,
  retentionUntil: '2030-01-01',
  compilationStatus: 'pending',
  createdAt: '2026-01-01T00:00:00.000Z',
});
const remote = (id: string, title = id) => ({ id, teacher_id: 't-1', title, retention_until: '2030-01-01', compilation_status: 'pending', created_at: '2026-01-01T00:00:00.000Z' });

describe('exam overview and mirror (issue #414)', () => {
  let key: CryptoKey;

  beforeEach(async () => {
    await db.exams.clear();
    offlineQueue.set([]);
    vi.mocked(api.get).mockReset();
    key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(3), { name: 'AES-GCM', length: 256 }, true, [
      'encrypt',
      'decrypt',
    ]);
  });

  it('lists the summaries with their counts plus queued creations, without GET /exams', async () => {
    await db.exams.bulkPut([await encryptExam(exam('stale'), key), await encryptExam(exam('pending'), key)]);
    offlineQueue.set([{ id: 'q1', url: '/exams', method: 'POST', body: { id: 'pending' }, timestamp: 0 }]);
    vi.mocked(api.get).mockResolvedValue([{ ...remote('remote'), submission_count: 3, graded_count: 1, open_objection_count: 2 }]);

    const { exams, failed } = await loadExamOverview(key);

    expect(failed).toBe(false);
    expect(exams.map((e) => e.id).sort((a, b) => a.localeCompare(b))).toEqual(['pending', 'remote']);
    expect(exams.find((e) => e.id === 'remote')).toMatchObject({ submissionCount: 3, gradedCount: 1, openObjectionCount: 2 });
    expect(vi.mocked(api.get).mock.calls.map((c) => c[0])).toEqual(['/exams/summaries']);
  });

  it('falls back to the local copy when the summaries fail', async () => {
    await db.exams.put(await encryptExam(exam('cached'), key));
    vi.mocked(api.get).mockRejectedValue(new Error('unreachable'));

    const { exams, failed } = await loadExamOverview(key);

    expect(failed).toBe(true);
    expect(exams.map((e) => e.id)).toEqual(['cached']);
  });

  it('mirror: purges stale exams, keeps queued creations, rewrites only changed rows', async () => {
    await db.exams.bulkPut([await encryptExam(exam('stale'), key), await encryptExam(exam('pending'), key), await encryptExam(exam('same'), key)]);
    offlineQueue.set([{ id: 'q1', url: '/exams', method: 'POST', body: { id: 'pending' }, timestamp: 0 }]);
    vi.mocked(api.get).mockResolvedValue([remote('same'), remote('new', 'Neu')]);
    // First pass stores the server's form of "same"; the second must leave that row untouched.
    await syncExamMirror(key);
    const stored = await db.exams.get('same');
    await syncExamMirror(key);

    expect((await db.exams.toArray()).map((e) => e.id).sort((a, b) => a.localeCompare(b))).toEqual(['new', 'pending', 'same']);
    expect((await db.exams.get('same'))?.payloadIv).toEqual(stored?.payloadIv);
    expect((await decryptExam((await db.exams.get('new'))!, key)).title).toBe('Neu');
  });

  it('mirror: keeps the row of an exam whose results exist only here, and asks once it is gone for good', async () => {
    const { storagePolicyStore } = await import('../src/lib/stores/storagePolicy');
    const { orphanedResults } = await import('../src/lib/services/orphanedResults');
    await db.exams.bulkPut([await encryptExam(exam('gone'), key), await encryptExam(exam('empty'), key)]);
    await db.submissions.put({ id: 's1', examId: 'gone', pseudonymHmac: 'p', createdAt: '' } as never);
    const missing = Object.assign(new Error('gone'), { status: 404 });
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path === '/exams') return [remote('live')];
      if (path === '/trash') return { grace_days: 7, groups: [] };
      throw missing;
    });
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    try {
      await syncExamMirror(key);
      expect((await db.exams.toCollection().primaryKeys()).sort((a, b) => a.localeCompare(b))).toEqual(['gone', 'live']);
      expect(await db.submissions.count()).toBe(1);
      expect(get(orphanedResults)).toMatchObject([{ examId: 'gone', papers: 1, students: 0 }]);
    } finally {
      storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
      await db.submissions.clear();
    }
    // Stray results in all-server mode are never asked about: the banner that uploads them does that.
    await syncExamMirror(key);
    expect(get(orphanedResults)).toEqual([]);
  });

  it('mirror: an exercise linked in two exams is written once and not rewritten on the next sync', async () => {
    await db.exercises.clear();
    const shared = (order: number) => ({ id: 'ex-shared', name: 'Shared', max_points: 2, order_index: order, version_id: 'v-1' });
    vi.mocked(api.get).mockResolvedValue([
      { ...remote('a'), exercises: [shared(1)] },
      { ...remote('b'), exercises: [shared(4)] },
    ]);
    const put = vi.spyOn(db.exercises, 'bulkPut');
    await syncExamMirror(key);
    expect(put).toHaveBeenCalledTimes(1);
    expect(put.mock.calls[0][0]).toHaveLength(1);
    const stored = await db.exercises.get('ex-shared');
    await syncExamMirror(key);
    expect(put).toHaveBeenCalledTimes(1);
    expect((await db.exercises.get('ex-shared'))?.payloadIv).toEqual(stored?.payloadIv);
    put.mockRestore();
  });
});
