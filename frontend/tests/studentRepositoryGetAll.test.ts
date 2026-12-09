import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { describe, expect, it, vi } from 'vitest';
import { api } from '../src/lib/api/client';
import { studentRepository } from '../src/lib/repositories/studentRepository';

vi.mock('../src/lib/api/client', () => ({ api: { get: vi.fn() } }));
vi.mock('../src/lib/stores/storagePolicy', async (importOriginal) => ({ ...(await importOriginal<object>()), resultsAreLocal: () => false }));

const exams = Array.from({ length: 14 }, (_, i) => ({ id: `e${i}` }));

/** Answers every student list after a tick and records how many were in flight at once. */
function trackParallel(fail?: string) {
  const urls: string[] = [];
  let inFlight = 0;
  let peak = 0;
  vi.mocked(api.get).mockImplementation(async (url: string) => {
    urls.push(url);
    inFlight += 1;
    peak = Math.max(peak, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight -= 1;
    if (fail && url.includes(fail)) throw new Error('read failed');
    return [];
  });
  return { urls, peak: () => peak };
}

describe('studentRepository.getAll (issue #414)', () => {
  it('reads the known exams in parallel batches and never fetches GET /exams', async () => {
    const t = trackParallel();
    await studentRepository.getAll(null, exams);
    expect(t.urls).toHaveLength(14);
    expect(t.urls.every((u) => /^\/exams\/e\d+\/students$/.test(u))).toBe(true);
    expect(t.peak()).toBeGreaterThan(1);
    expect(t.peak()).toBeLessThanOrEqual(6);
  });

  it('throws when one exam read fails, never a partial list', async () => {
    trackParallel('/exams/e9/');
    await expect(studentRepository.getAll(null, exams)).rejects.toThrow('read failed');
  });
});
