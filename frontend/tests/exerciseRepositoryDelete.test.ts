import { beforeEach, describe, expect, it, vi } from 'vitest';
import { exerciseRepository } from '../src/lib/repositories/exerciseRepository';
import { api } from '../src/lib/api/client';
import { db } from '../src/lib/db/db';

const { resourcesDelete } = vi.hoisted(() => ({ resourcesDelete: vi.fn().mockResolvedValue(0) }));

vi.mock('../src/lib/db/db', () => ({
  db: {
    exercises: { delete: vi.fn().mockResolvedValue(undefined) },
    exerciseResources: { where: vi.fn(() => ({ equals: vi.fn(() => ({ delete: resourcesDelete })) })) },
  },
}));

vi.mock('../src/lib/api/client', () => ({
  api: { get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

// A refused (non-transient) delete is rethrown, as the real queue does.
vi.mock('../src/lib/services/offlineQueue', () => ({
  enqueueOrThrow: vi.fn((err: unknown) => {
    throw err;
  }),
}));

describe('exerciseRepository.delete', () => {
  beforeEach(() => vi.clearAllMocks());

  it('keeps the local copy when the server refuses the delete', async () => {
    vi.mocked(api.delete).mockRejectedValue(Object.assign(new Error('forbidden'), { status: 403 }));

    await expect(exerciseRepository.delete('ex-1')).rejects.toThrow('forbidden');

    expect(db.exercises.delete).not.toHaveBeenCalled();
    expect(resourcesDelete).not.toHaveBeenCalled();
  });

  it('drops the local copy once the server deleted it', async () => {
    vi.mocked(api.delete).mockResolvedValue(undefined);

    await exerciseRepository.delete('ex-1');

    expect(db.exercises.delete).toHaveBeenCalledWith('ex-1');
    expect(resourcesDelete).toHaveBeenCalled();
  });
});
