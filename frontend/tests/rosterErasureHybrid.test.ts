import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({
  get: vi.fn(),
  put: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
  post: vi.fn(),
}));

vi.mock('../src/lib/api/client', async (importOriginal) => ({ ...(await importOriginal<object>()), api }));
// A hybrid account: results live here, the server holds only an old copy it may no longer write to.
vi.mock('../src/lib/stores/storagePolicy', async (importOriginal) => ({ ...(await importOriginal<object>()), resultsAreLocal: () => true }));

const { ApiError } = await import('../src/lib/api/client');
const { db } = await import('../src/lib/db/db');
const { encryptCourse, encryptGradeItem } = await import('../src/lib/db/dbEncryption');
const { eraseRosterStudent } = await import('../src/lib/gdpr/rosterSubject');
const { gradebookServerReads } = await import('../src/lib/repositories/gradebookRepository');
const { courseRepository, rosterServerReads, rosterStudentRepository } = await import('../src/lib/repositories/rosterRepository');
const { sessionStore } = await import('../src/lib/stores/session');
const { hkdfMasterKey } = await import('./helpers/keys');

const STUDENT = 's-1';
const refused = () => new ApiError(403, 'ERR_FEATURE_NOT_ALLOWED', 'Storing grading results on the server is not enabled for this account.');

describe('eraseRosterStudent for a hybrid account without server results (E2)', () => {
  let key: CryptoKey;

  beforeEach(async () => {
    vi.restoreAllMocks();
    Object.values(api).forEach((fn) => fn.mockReset());
    await db.auditLog.clear();
    key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(7), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
    vi.spyOn(rosterStudentRepository, 'delete').mockResolvedValue();
    vi.spyOn(courseRepository, 'dropFromSeats').mockResolvedValue();
    // Gated writes (sealed rows) are refused; deletes and clearing the details are not.
    api.put.mockRejectedValue(refused());
    api.patch.mockImplementation(async (_path: string, body: { details: unknown }) => {
      if (body.details !== null) throw refused();
    });
    api.delete.mockResolvedValue(undefined);
  });

  it('deletes the old copy it may not rewrite, and still writes the audit entry', async () => {
    const item = await encryptGradeItem({ id: 'gi-1', courseId: 'c-1', title: 'Talk', teams: [{ id: 't-1', name: 'A', memberIds: [STUDENT, 's-2'] }] } as never, key);
    const course = await encryptCourse({ id: 'c-1', title: 'Physics', seatingPlans: [{ id: 'p-1', name: 'Plan', cols: 1, rows: 1, front: 'top', cells: ['a'], seats: { a: STUDENT } }] } as never, key);
    vi.spyOn(gradebookServerReads, 'items').mockResolvedValue([item]);
    vi.spyOn(rosterServerReads, 'courses').mockResolvedValue([course]);

    await eraseRosterStudent(STUDENT);

    expect(api.delete).toHaveBeenCalledWith('/gradebook/items/gi-1?permanent=true', expect.anything());
    expect(api.patch).toHaveBeenCalledWith('/courses/c-1', { details: null }, expect.anything());
    expect(await db.auditLog.count()).toBe(1);
  });

  it('writes the audit entry even when clearing the old copy fails, then reports the failure', async () => {
    const item = await encryptGradeItem({ id: 'gi-1', courseId: 'c-1', title: 'Talk', teams: [{ id: 't-1', name: 'A', memberIds: [STUDENT] }] } as never, key);
    vi.spyOn(gradebookServerReads, 'items').mockResolvedValue([item]);
    vi.spyOn(rosterServerReads, 'courses').mockResolvedValue([]);
    api.delete.mockImplementation(async (path: string) => {
      if (path.startsWith('/gradebook/')) throw new ApiError(500, 'ERR_INTERNAL', 'boom');
    });

    await expect(eraseRosterStudent(STUDENT)).rejects.toThrow('boom');
    expect(await db.auditLog.count()).toBe(1);
  });

  it('announces the rewrite of the old copy, so the server takes it and nothing else of the item is lost', async () => {
    const item = await encryptGradeItem({ id: 'gi-1', courseId: 'c-1', title: 'Talk', teams: [{ id: 't-1', name: 'A', memberIds: [STUDENT, 's-2'] }] } as never, key);
    const course = await encryptCourse({ id: 'c-1', title: 'Physics', seatingPlans: [{ id: 'p-1', name: 'Plan', cols: 1, rows: 1, front: 'top', cells: ['a'], seats: { a: STUDENT } }] } as never, key);
    vi.spyOn(gradebookServerReads, 'items').mockResolvedValue([item]);
    vi.spyOn(rosterServerReads, 'courses').mockResolvedValue([course]);
    api.put.mockReset().mockResolvedValue(undefined);
    api.patch.mockReset().mockResolvedValue(undefined);

    await eraseRosterStudent(STUDENT);

    const announced = expect.objectContaining({ headers: { 'X-Results-Write': 'erasure' } });
    expect(api.put).toHaveBeenCalledWith('/gradebook/items/gi-1', expect.anything(), announced);
    expect(api.patch).toHaveBeenCalledWith('/courses/c-1', expect.anything(), announced);
    expect(api.delete).not.toHaveBeenCalledWith('/gradebook/items/gi-1?permanent=true', expect.anything());
  });
});
