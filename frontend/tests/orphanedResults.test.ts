import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { get } from 'svelte/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api/client', () => ({ api: { get: vi.fn() } }));

import { api } from '../src/lib/api/client';
import { clearAllTables, db } from '../src/lib/db/db';
import { checkOrphanedResults, examIdsWithLocalResults, orphanedResults, removeOrphanedResults } from '../src/lib/services/orphanedResults';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';

const failure = (status: number) => Object.assign(new Error(String(status)), { status });

/** What the server answers for `/trash` and `/exams/{id}`. */
function server({ exam, trashed = [] as string[] }: { exam: number | 'there'; trashed?: string[] }) {
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path === '/trash') return { grace_days: 7, groups: trashed.map((id) => ({ group_id: id, entries: [{ id, kind: 'exam', label: { exam_id: id } }] })) };
    if (exam === 'there') return { id: path.split('/').at(-1), title: 'T', exercises: [] };
    throw failure(exam);
  });
}

const rows = async () => [await db.examStudents.count(), await db.submissions.count(), await db.submissionBlobs.count(), await db.exerciseScores.count()];

describe('results whose exam is gone from the server', () => {
  beforeEach(async () => {
    await clearAllTables();
    vi.mocked(api.get).mockReset();
    orphanedResults.set([]);
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    await db.examStudents.put({ examId: 'e1', pseudonymHmac: 'p1', pseudonymVersion: 2 } as never);
    await db.submissions.put({ id: 's1', examId: 'e1', pseudonymHmac: 'p1', createdAt: '' } as never);
    await db.submissionBlobs.put({ id: 's1', scanCt: new Uint8Array([1]), scanIv: new Uint8Array(12) } as never);
    await db.exerciseScores.put({ id: 'x1', submissionId: 's1', exerciseId: 'q' } as never);
    await db.examStudents.put({ examId: 'e2', pseudonymHmac: 'p1', pseudonymVersion: 2 } as never);
  });

  it('asks, and changes nothing by itself', async () => {
    server({ exam: 404 });
    expect([...(await examIdsWithLocalResults())].sort((a, b) => a.localeCompare(b))).toEqual(['e1', 'e2']);
    await checkOrphanedResults(['e1']);
    expect(get(orphanedResults)).toEqual([{ examId: 'e1', students: 1, papers: 1 }]);
    expect(await rows()).toEqual([2, 1, 1, 1]);
    expect(await db.trash.count()).toBe(0);
  });

  it('does not ask while the exam can come back from the trash, is there after all, or the server does not answer', async () => {
    server({ exam: 404, trashed: ['e1'] });
    await checkOrphanedResults(['e1']);
    expect(get(orphanedResults)).toEqual([]);
    server({ exam: 'there' });
    await checkOrphanedResults(['e1']);
    expect(get(orphanedResults)).toEqual([]);
    server({ exam: 503 });
    await expect(checkOrphanedResults(['e1'])).rejects.toThrow('503');
    expect(get(orphanedResults)).toEqual([]);
  });

  it('moves exactly this exam into the browser trash after a yes', async () => {
    server({ exam: 404 });
    await checkOrphanedResults(['e1', 'e2']);
    expect(await removeOrphanedResults('e1')).toBe(true);
    expect(await rows()).toEqual([1, 0, 0, 0]);
    const [entry] = await db.trash.toArray();
    expect(entry).toMatchObject({ kind: 'exam', examId: 'e1', rows: { examStudents: [{ pseudonymHmac: 'p1' }], submissions: [{ id: 's1' }], exerciseScores: [{ id: 'x1' }] } });
    const days = (Date.parse(entry.purgeAfter) - Date.now()) / 86_400_000;
    expect(days).toBeGreaterThan(6.9);
    expect(get(orphanedResults).map((e) => e.examId)).toEqual(['e2']);
  });

  it('checks again before deleting: an exam that is back, an offline browser and a changed mode keep everything', async () => {
    server({ exam: 'there' });
    expect(await removeOrphanedResults('e1')).toBe(false);
    server({ exam: 0 });
    await expect(removeOrphanedResults('e1')).rejects.toThrow();
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
    server({ exam: 404 });
    expect(await removeOrphanedResults('e1')).toBe(false);
    await checkOrphanedResults(['e1']);
    expect(get(orphanedResults)).toEqual([]);
    expect(await rows()).toEqual([2, 1, 1, 1]);
  });
});
