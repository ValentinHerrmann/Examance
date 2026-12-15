import { describe, expect, it, vi } from 'vitest';

const { linkDelete, linkPut } = vi.hoisted(() => ({
  linkDelete: vi.fn().mockResolvedValue(0),
  linkPut: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('$app/env', () => ({ browser: true }));
vi.mock('../src/lib/api/client', () => ({ api: { get: vi.fn() } }));
vi.mock('../src/lib/db/db', () => ({
  db: {
    exercises: { bulkPut: vi.fn().mockResolvedValue(undefined) },
    examExercises: { where: () => ({ equals: () => ({ delete: linkDelete, toArray: vi.fn().mockResolvedValue([]) }) }), bulkPut: linkPut },
    examMcGroups: { where: () => ({ equals: () => ({ delete: vi.fn() }) }), bulkPut: vi.fn() },
    transaction: (_mode: string, _tables: unknown, fn: () => Promise<void>) => fn(),
  },
}));
vi.mock('../src/lib/db/dbEncryption', () => ({
  encryptExercise: vi.fn(async (ex: unknown) => ex),
  loadExamEncrypted: vi.fn(),
  loadExamExercisesEncrypted: vi.fn().mockResolvedValue([{ id: 'stale-ex', title: 'Stale' }]),
  loadExercisesEncrypted: vi.fn(),
  loadLocalMcGroups: vi.fn().mockResolvedValue([]),
}));
vi.mock('../src/lib/repositories/examRepository', () => ({ examRepository: {} }));
vi.mock('../src/lib/repositories/submissionRepository', () => ({ submissionRepository: {} }));

import { api } from '../src/lib/api/client';
import { loadExamData, type ExamLoadTarget } from '../src/lib/exam/loadExam';

// Regression (#476): an empty exercise list from the server kept showing the stale local exercises, which a later save could re-add.
describe('loadExamData', () => {
  it('trusts an empty exercise list from the server and clears the local links', async () => {
    (api.get as any).mockResolvedValue({ id: 'e1', title: 'Exam', exercises: [], mc_groups: [] });
    const target: ExamLoadTarget = { exam: null, allExercises: [], allMcGroups: [], isLocalFallback: false, errorMsg: '' };

    expect(await loadExamData('e1', { key: null, authenticated: true, isStale: () => false }, target)).toBe(true);

    expect(target.allExercises).toEqual([]);
    expect(linkDelete).toHaveBeenCalled();
    expect(linkPut).toHaveBeenCalledWith([]);
  });
});
