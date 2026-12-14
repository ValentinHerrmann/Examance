import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api/client';
import { importPayloadToServer } from '../src/lib/archive/serverImport';
import { newReport } from '../src/lib/archive/report';

vi.mock('../src/lib/api/client', () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const exercise = { id: 'ex-1', name: 'Q1', latexBody: '', maxPoints: 1, version: 1 };

describe('importPayloadToServer exercise ownership', () => {
  beforeEach(() => vi.clearAllMocks());

  it('reports a transient ownership read as failed instead of creating a duplicate', async () => {
    vi.mocked(api.get).mockRejectedValue(Object.assign(new Error('busy'), { status: 503 }));
    const report = newReport('import');

    const result = await importPayloadToServer({ exercises: [exercise] }, { report });

    expect(api.post).not.toHaveBeenCalled();
    expect(report.counts.exercises?.failed).toBe(1);
    expect(result.errors).toHaveLength(1);
  });

  it('creates the exercise when the server does not know it (404)', async () => {
    vi.mocked(api.get).mockRejectedValue(Object.assign(new Error('gone'), { status: 404 }));
    vi.mocked(api.post).mockResolvedValue({ id: 'ex-1', exercise_group_id: 'g-1' });
    const report = newReport('import');

    await importPayloadToServer({ exercises: [exercise] }, { report });

    expect(api.post).toHaveBeenCalledWith('/exercises', expect.objectContaining({ id: 'ex-1' }), { silentError: true });
    expect(report.counts.exercises?.created).toBe(1);
  });
});
