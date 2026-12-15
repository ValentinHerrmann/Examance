import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExerciseRecord } from '../src/lib/db/schema';

const get = vi.fn();
const bulkPut = vi.fn(async (_rows: unknown[]) => {});
vi.mock('../src/lib/api/client', () => ({ api: { get: (...a: unknown[]) => get(...a) } }));
vi.mock('../src/lib/db/db', () => ({ db: { exercises: { bulkPut: (rows: unknown[]) => bulkPut(rows) } } }));
vi.mock('../src/lib/db/dbEncryption', () => ({ encryptExercise: async (ex: ExerciseRecord) => ({ ...ex, sealed: true }) }));
vi.mock('../src/lib/exercise-library/exerciseMapping', () => ({ mapApiToExerciseRecord: (row: { id: string; code_withheld?: boolean }) => ({ id: row.id, codeWithheld: !!row.code_withheld }) }));

const { loadLibraryExercises } = await import('../src/lib/exercise-library/loadLibrary');

describe('loadLibraryExercises', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reads the server, mirrors it and drops exercises without code', async () => {
    get.mockResolvedValueOnce([{ id: 'a' }, { id: 'b', code_withheld: true }]);
    expect(await loadLibraryExercises(null)).toEqual([{ id: 'a', codeWithheld: false }]);
    expect(bulkPut).toHaveBeenCalledTimes(1);
  });

  // Issue #469: the old fallback re-read the server and could show exercises deleted on another device.
  it('fails when the server cannot answer instead of showing a stale copy', async () => {
    get.mockRejectedValueOnce(new Error('offline'));
    await expect(loadLibraryExercises(null)).rejects.toThrow('offline');
    expect(bulkPut).not.toHaveBeenCalled();
  });
});
