/** Exam delete dialogs (issue #472): the statistics keep choice reaches only exams whose delete succeeded. */
import { describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ setKeep: vi.fn(async (_id: string, _keep: boolean) => {}) }));
vi.mock('#lib/repositories/statisticsRepository', () => ({ statisticsRepository: { setKeep: mocks.setKeep } }));

const { deleteKeepingStatistics } = await import('#lib/analytics/deleteKeepingStatistics');

describe('deleteKeepingStatistics', () => {
  it('leaves the flag of an exam whose delete failed unchanged (regression #472)', async () => {
    mocks.setKeep.mockClear();
    const deleteExam = vi.fn(async (id: string) => {
      if (id === 'e2') throw new Error('refused');
    });
    const outcome = await deleteKeepingStatistics(['e1', 'e2', 'e3'], { e1: 'r1', e2: 'r2' }, false, deleteExam);

    expect(deleteExam).toHaveBeenCalledTimes(3);
    expect(mocks.setKeep.mock.calls).toEqual([['r1', false]]);
    expect(outcome.deleteFailed.map((f) => f.examId)).toEqual(['e2']);
    expect(outcome.keepFailed).toEqual([]);
  });

  it('sets the flag only after the delete and reports a failed save', async () => {
    mocks.setKeep.mockClear();
    const order: string[] = [];
    mocks.setKeep.mockImplementationOnce(async (id: string) => {
      order.push(`keep:${id}`);
      throw new Error('offline');
    });
    const outcome = await deleteKeepingStatistics(['e1'], { e1: 'r1' }, true, async (id) => {
      order.push(`delete:${id}`);
    });

    expect(order).toEqual(['delete:e1', 'keep:r1']);
    expect(outcome.keepFailed).toEqual(['e1']);
  });
});
