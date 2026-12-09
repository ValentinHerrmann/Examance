import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { writable } from 'svelte/store';
import type { Table } from 'dexie';

const session = writable<{ sessionKey: CryptoKey | null; role: string; teacherId: string; email: string }>({
  sessionKey: null,
  role: 'teacher',
  teacherId: 't-a',
  email: 'a@example.test',
});

vi.mock('../src/lib/stores/session', () => ({
  sessionStore: session,
  hasLegacyLocalVault: () => false,
  removeLegacyLocalVault: () => {},
  sessionFallbackKeys: () => [],
}));

vi.mock('../src/lib/stores/capabilities', () => ({
  AccountMismatchError: class extends Error {},
  allowedModesFrom: () => ['all-server', 'hybrid'],
  cachedCapabilities: () => null,
  capabilitiesStore: writable(null),
  clearCapabilities: () => {},
  fetchCapabilities: async () => ({ storageMode: 'hybrid' }),
  loadCapabilities: async () => ({ storageMode: 'hybrid' }),
}));

const { db, vaultTables } = await import('../src/lib/db/db');
const { openWorkspace } = await import('../src/lib/db/workspace');

const newKey = () => crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);

async function signIn(teacherId: string): Promise<void> {
  session.set({ sessionKey: await newKey(), role: 'teacher', teacherId, email: `${teacherId}@example.test` });
}

/** Account A claims the browser and leaves `rows` in `table`; then account B opens it. */
async function openAsOtherAccount(table: () => Table, rows: object[]) {
  await signIn('t-a');
  expect(await openWorkspace()).toEqual({ state: 'ok' });
  await table().bulkPut(rows);
  await signIn('t-b');
  return openWorkspace();
}

beforeEach(async () => {
  if (!db.isOpen()) await db.open();
  await Promise.all([...vaultTables(), db.workspace].map((t) => t.clear()));
});

describe('a foreign hybrid workspace (gradebook and participation live only here)', () => {
  it.each([
    ['courseDetails', () => db.courseDetails, { id: 'c-1' }],
    ['rosterStudents', () => db.rosterStudents, { id: 's-1' }],
    ['courseEnrolments', () => db.courseEnrolments, { id: 'en-1', courseId: 'c-1', studentId: 's-1' }],
    ['gradeItems', () => db.gradeItems, { id: 'gi-1', courseId: 'c-1' }],
    ['gradeEntries', () => db.gradeEntries, { id: 'ge-1', itemId: 'gi-1', studentId: 's-1' }],
    ['participationNotes', () => db.participationNotes, { id: 'n-1', courseId: 'c-1', studentId: 's-1' }],
  ] as const)('is never wiped when it holds only %s rows', async (_name, table, row) => {
    const status = await openAsOtherAccount(table, [row]);

    expect(status.state).toBe('blocked');
    expect(await table().count()).toBe(1);
  });

  it('is never wiped while its browser trash still holds restorable results', async () => {
    const entry = { id: 'tr-1', groupId: 'g-1', kind: 'student' as const, examId: 'e-1', deletedAt: '2026-01-01T00:00:00Z', purgeAfter: '2999-01-01T00:00:00Z', rows: {} };
    const status = await openAsOtherAccount(() => db.trash, [entry]);

    expect(status.state).toBe('blocked');
    expect(await db.trash.count()).toBe(1);
  });

  it('is taken over when it holds only a cache of server data', async () => {
    const status = await openAsOtherAccount(() => db.exams, [{ id: 'e-1' }]);

    expect(status).toEqual({ state: 'ok' });
    expect(await db.exams.count()).toBe(0);
  });
});
