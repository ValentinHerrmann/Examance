import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { db } from '../src/lib/db/db';
import type { ExerciseScoreRecord, SubmissionRecord } from '../src/lib/db/schema';
import { submissionRepository } from '../src/lib/repositories/submissionRepository';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';
import { captureLocal, listLocalTrash, purgeLocalGroup, restoreLocalGroup, sweepLocalTrash } from '../src/lib/trash/localTrash';
import { skipLines } from '../src/lib/trash/api';
import { examExists } from '../src/lib/trash/trashService';
import { api } from '../src/lib/api/client';

vi.mock('../src/lib/api/client', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

const EXAM = 'exam-1';
// Stored rows as the vault holds them; the trash never opens them, so their sealed fields are opaque here.
const submission = { id: 'sub-1', examId: EXAM, pseudonymHmac: 'p'.repeat(64), pseudonymVersion: 2, createdAt: '' } as SubmissionRecord;
// As a restore stores it: the presence flags sit on the row, the (absent) blobs in `submissionBlobs` (issue #414).
const restoredRow = { ...submission, hasScan: false, hasAnnotations: false };
const score = { id: 'score-1', submissionId: 'sub-1', exerciseId: 'ex-1', payloadCt: new Uint8Array([1]) } as ExerciseScoreRecord;

describe('browser trash (issue #125)', () => {
  beforeEach(async () => {
    await Promise.all([db.submissions.clear(), db.exerciseScores.clear(), db.trash.clear()]);
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    await db.submissions.put(submission);
    await db.exerciseScores.put(score);
  });

  it('keeps a deleted submission with its scores and restores them as stored', async () => {
    await submissionRepository.delete(EXAM, 'sub-1', { group: 'g-1' });
    expect(await db.submissions.count()).toBe(0);
    expect(await db.exerciseScores.count()).toBe(0);

    const [entry] = await listLocalTrash();
    expect(entry).toMatchObject({ groupId: 'g-1', kind: 'submission', examId: EXAM, submissionId: 'sub-1' });

    const result = await restoreLocalGroup('g-1', null, async () => true);
    expect(result).toEqual({ restored: { scan_submissions: 1, exercise_scores: 1 }, skipped: [] });
    expect(await db.submissions.get('sub-1')).toEqual(restoredRow);
    expect(await db.exerciseScores.get('score-1')).toEqual(score);
    expect(await listLocalTrash()).toEqual([]);
  });

  it('never overwrites a row that exists again and skips rows of a deleted exam', async () => {
    await submissionRepository.delete(EXAM, 'sub-1', { group: 'g-2' });
    await db.submissions.put({ ...submission, totalScore: 3 });
    await db.exerciseScores.put({ ...score, payloadCt: new Uint8Array([2]) });
    const kept = await restoreLocalGroup('g-2', null, async () => true);
    expect(kept.skipped.map((s) => s.reason)).toEqual(['already_exists', 'already_exists']);
    expect((await db.submissions.get('sub-1'))?.totalScore).toBe(3);
    expect((await db.exerciseScores.get('score-1'))?.payloadCt).toEqual(new Uint8Array([2]));

    await submissionRepository.delete(EXAM, 'sub-1', { group: 'g-3' });
    const orphan = await restoreLocalGroup('g-3', null, async () => false);
    expect(orphan.skipped).toEqual([{ table: 'exams', id: EXAM, reason: 'parent_missing' }]);
    expect(await db.submissions.count()).toBe(0);
    // A skipped entry stays until its grace period ends (issue #281).
    expect((await listLocalTrash()).map((entry) => entry.groupId)).toEqual(['g-3']);
  });

  it('keeps every entry when the exam check fails (issue #281)', async () => {
    await submissionRepository.delete(EXAM, 'sub-1', { group: 'g-6' });
    const failing = async () => {
      throw Object.assign(new Error('HTTP 503'), { status: 503 });
    };
    await expect(restoreLocalGroup('g-6', null, failing)).rejects.toMatchObject({ status: 503 });
    expect(await db.submissions.count()).toBe(0);
    expect((await listLocalTrash()).map((entry) => entry.groupId)).toEqual(['g-6']);

    await restoreLocalGroup('g-6', null, async () => true);
    expect(await db.submissions.get('sub-1')).toEqual(restoredRow);
    expect(await listLocalTrash()).toEqual([]);
  });

  it('removes only the restored entries of a group spanning a live and a deleted exam (issue #281)', async () => {
    await db.submissions.put({ ...submission, id: 'sub-2', examId: 'exam-2' });
    await submissionRepository.delete(EXAM, 'sub-1', { group: 'g-7' });
    await submissionRepository.delete('exam-2', 'sub-2', { group: 'g-7' });

    const result = await restoreLocalGroup('g-7', null, async (examId) => examId === EXAM);
    expect(result.skipped).toEqual([{ table: 'exams', id: 'exam-2', reason: 'parent_missing' }]);
    expect(await db.submissions.get('sub-1')).toEqual(restoredRow);
    expect((await listLocalTrash()).map((entry) => entry.examId)).toEqual(['exam-2']);
  });

  it('keeps a score waiting for its submission until that comes back from another entry (issue #475)', async () => {
    await captureLocal({ group: 'g-score' }, { kind: 'scores', examId: EXAM, submissionId: 'sub-1', rows: { exerciseScores: [score] } });
    await db.exerciseScores.clear();
    await submissionRepository.delete(EXAM, 'sub-1', { group: 'g-sub' });

    const early = await restoreLocalGroup('g-score', null, async () => true);
    expect(early.skipped).toEqual([{ table: 'exercise_scores', id: 'score-1', reason: 'parent_missing' }]);
    const [kept] = (await listLocalTrash()).filter((entry) => entry.groupId === 'g-score');
    expect(kept.rows).toEqual({ exerciseScores: [score] });

    await restoreLocalGroup('g-sub', null, async () => true);
    expect(await restoreLocalGroup('g-score', null, async () => true)).toEqual({ restored: { exercise_scores: 1 }, skipped: [] });
    expect(await db.exerciseScores.get('score-1')).toEqual(score);
    expect(await listLocalTrash()).toEqual([]);
  });

  it('checks the exam on the server only: a 404 is gone, another failure throws (issue #475)', async () => {
    await db.exams.put({ id: EXAM } as never);
    vi.mocked(api.get).mockRejectedValueOnce(Object.assign(new Error('HTTP 404'), { status: 404 }));
    expect(await examExists(EXAM)).toBe(false);
    vi.mocked(api.get).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await expect(examExists(EXAM)).rejects.toThrow('Failed to fetch');
    vi.mocked(api.get).mockResolvedValueOnce({ id: EXAM, exercises: [] });
    expect(await examExists(EXAM)).toBe(true);
    await db.exams.clear();
  });

  it('stores nothing for a permanent delete, erases on request and after the grace period', async () => {
    await submissionRepository.delete(EXAM, 'sub-1', { permanent: true });
    expect(await db.trash.count()).toBe(0);

    await db.submissions.put(submission);
    await submissionRepository.delete(EXAM, 'sub-1', { group: 'g-4' });
    await purgeLocalGroup('g-4');
    expect(await db.trash.count()).toBe(0);

    await db.submissions.put(submission);
    await submissionRepository.delete(EXAM, 'sub-1', { group: 'g-5' });
    await db.trash.toCollection().modify({ purgeAfter: new Date(Date.now() - 1000).toISOString() });
    await sweepLocalTrash();
    expect(await db.trash.count()).toBe(0);
  });
});

describe('skipLines', () => {
  it('lists equal skips once with their count and every exam on its own', () => {
    const skip = (table: string, id: string, reason: string) => ({ table, id, reason });
    expect(
      skipLines([skip('exams', 'e1', 'waiting'), skip('exams', 'e2', 'waiting'), skip('exercise_scores', 's1', 'detached'), skip('exercise_scores', 's2', 'detached'), skip('exercise_scores', 's3', 'waiting')])
    ).toEqual([
      { table: 'exams', reason: 'waiting', count: 1, examId: 'e1' },
      { table: 'exams', reason: 'waiting', count: 1, examId: 'e2' },
      { table: 'exercise_scores', reason: 'detached', count: 2 },
      { table: 'exercise_scores', reason: 'waiting', count: 1 },
    ]);
  });
});
