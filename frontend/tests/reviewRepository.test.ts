import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../src/lib/api/client';
import { reviewRepository } from '../src/lib/repositories/reviewRepository';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';
import { emitExamChanged } from '../src/lib/stores/examChanges';

vi.mock('../src/lib/api/client', () => ({ api: { get: vi.fn(), put: vi.fn() } }));
vi.mock('../src/lib/stores/examChanges', () => ({ emitExamChanged: vi.fn() }));
vi.mock('../src/lib/db/dbEncryption', () => ({
  encryptReview: vi.fn(async (r: object) => ({ ...r, payloadCt: new Uint8Array([1]), payloadIv: new Uint8Array([2]) })),
  decryptReview: vi.fn(async (r: object) => r),
}));

describe('reviewRepository.getBySubmission (all-server)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
  });

  it('reads the 200 JSON null of a submission without a review as no review', async () => {
    vi.mocked(api.get).mockResolvedValue(null);
    await expect(reviewRepository.getBySubmission('exam-1', 'sub-1', null)).resolves.toBeNull();
  });

  it('lets a failed read throw instead of reading as no review', async () => {
    vi.mocked(api.get).mockRejectedValue(Object.assign(new Error('boom'), { status: 500 }));
    await expect(reviewRepository.getBySubmission('exam-1', 'sub-1', null)).rejects.toThrow('boom');
  });
});

describe('reviewRepository.save', () => {
  const review = { id: 'rev-1', submissionId: 'sub-1', items: [], submittedAt: null, repliedAt: null };

  beforeEach(() => vi.clearAllMocks());

  it.each(['all-server', 'hybrid'] as const)('refreshes the exam sidebar after a write (%s)', async (storageMode) => {
    storagePolicyStore.setPolicy({ storageMode, latexCompilation: 'local' });
    vi.mocked(api.put).mockResolvedValue(undefined);

    await reviewRepository.save('exam-1', review, null);

    expect(emitExamChanged).toHaveBeenCalledWith('exam-1');
  });
});
