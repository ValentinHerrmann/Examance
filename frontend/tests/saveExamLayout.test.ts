import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExamRecord, GradingKeyConfig } from '../src/lib/db/schema';

const patch = vi.fn();
const saveExamEncrypted = vi.fn(async (_exam: ExamRecord, _key: unknown) => {});
vi.mock('../src/lib/api/client', () => ({ api: { patch: (path: string, body: unknown, opts: unknown) => patch(path, body, opts) } }));
vi.mock('../src/lib/db/dbEncryption', () => ({ saveExamEncrypted: (exam: ExamRecord, key: unknown) => saveExamEncrypted(exam, key) }));

const { saveExamLayout } = await import('../src/lib/exam/saveExamLayout');

const key: GradingKeyConfig = { preset: 'custom', cutoffs: [{ grade: '1', label: '1', minPercentage: 50 }, { grade: '6', label: '6', minPercentage: 0 }] };

beforeEach(() => vi.clearAllMocks());

describe('saveExamLayout with the grading key (#465)', () => {
  it('sends only the key and keeps what another page saved meanwhile', async () => {
    patch.mockResolvedValue({ id: 'e1', title: 'Renamed elsewhere', grading_key: key });
    const stale = { id: 'e1', title: 'Old title' } as ExamRecord;
    const saved = await saveExamLayout(stale, { gradingKey: key });
    expect(patch).toHaveBeenCalledWith('/exams/e1', { grading_key: key }, { silentError: true });
    expect(saved).toMatchObject({ title: 'Renamed elsewhere', gradingKey: key });
    expect(saveExamEncrypted.mock.calls[0][0]).toMatchObject({ title: 'Renamed elsewhere' });
  });
});
