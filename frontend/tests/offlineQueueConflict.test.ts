// @vitest-environment jsdom
import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { get, writable } from 'svelte/store';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api/client', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock('../src/lib/stores/session', async (orig) => ({ ...(await orig<object>()), isUnlocked: writable(true), isAuthenticated: writable(true) }));

const { api } = await import('../src/lib/api/client');
const { db } = await import('../src/lib/db/db');
const { flushOfflineQueue, offlineQueue, queueStored: flushed } = await import('../src/lib/services/offlineQueue');
const { dialogQueue } = await import('../src/lib/stores/appDialogs');
const { sessionStore } = await import('../src/lib/stores/session');
const { hkdfMasterKey } = await import('./helpers/keys');
const { workspaceIdStore, workspaceStatusStore } = await import('../src/lib/stores/workspaceState');
import type { QueuedRequest } from '../src/lib/db/schema';
import type { SaveConflictChoice } from '../src/lib/stores/appDialogs';

const stale = () => Object.assign(new Error('changed'), { status: 412, code: 'ERR_SEALED_ROW_STALE' });
const older: QueuedRequest = { id: 'q1', url: '/x/1', method: 'PATCH', body: { name: 'A', expected_updated_at: 't1' }, timestamp: 1, workspaceId: 'w' };
const newer: QueuedRequest = { id: 'q2', url: '/x/1', method: 'PATCH', body: { name: 'B' }, timestamp: 2, workspaceId: 'w' };

async function answer(choice: SaveConflictChoice | null) {
  await vi.waitFor(() => expect(get(dialogQueue)[0]?.kind).toBe('saveConflict'));
  const [request] = get(dialogQueue);
  dialogQueue.set([]);
  if (request?.kind === 'saveConflict') request.settle(choice);
}

/** What a reload would find, opened. */
const stored = async () => {
  const rows = await db.sealedQueue.toArray();
  await flushed();
  const memory = new Map(get(offlineQueue).map((req) => [req.id, req]));
  return rows.sort((a, b) => a.timestamp - b.timestamp).map(({ ct: _ct, iv: _iv, ...row }) => ({ ...row, body: memory.get(row.id)?.body }));
};
const sent = () => vi.mocked(api.patch).mock.calls.map(([, body]) => body);

/** The older write meets a conflict, the teacher decides later. */
async function deferConflict() {
  vi.mocked(api.patch).mockRejectedValueOnce(stale());
  offlineQueue.set([older, newer]);
  const done = flushOfflineQueue();
  await answer(null);
  await done;
  await vi.waitFor(async () => expect((await stored())[0]?.awaitingDecision).toBe(true));
}

describe('a queued write saved elsewhere meanwhile (#465)', () => {
  beforeAll(async () => {
    const sessionKey = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(7), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey, sessionNonce: new Uint8Array(12) });
    workspaceIdStore.set('w');
    workspaceStatusStore.set({ state: 'ok' });
    await flushOfflineQueue();
  });

  beforeEach(async () => {
    vi.mocked(api.patch).mockReset().mockResolvedValue({});
    dialogQueue.set([]);
    offlineQueue.set([]);
    await vi.waitFor(async () => expect(await stored()).toEqual([]));
  });

  it('stops the replay and keeps the write stored, flagged, with what came after it unsent', async () => {
    await deferConflict();
    expect(sent()).toEqual([older.body]);
    expect(await stored()).toEqual([{ ...older, awaitingDecision: true }, newer]);
  });

  it('background replays do not send it or ask again', async () => {
    await deferConflict();
    await flushOfflineQueue();
    expect(sent()).toEqual([older.body]);
    expect(get(dialogQueue)).toEqual([]);
  });

  it('keep mine sends it again in its place, before the newer write', async () => {
    await deferConflict();
    vi.mocked(api.patch).mockRejectedValueOnce(stale());
    const done = flushOfflineQueue({ ask: true });
    await answer('mine');
    await done;
    await vi.waitFor(() => expect(sent()).toHaveLength(4));
    expect(sent().slice(2)).toEqual([{ name: 'A' }, newer.body]);
    await vi.waitFor(async () => expect(await stored()).toEqual([]));
  });

  it('take theirs deletes it and sends the rest', async () => {
    await deferConflict();
    vi.mocked(api.patch).mockRejectedValueOnce(stale());
    const done = flushOfflineQueue({ ask: true });
    await answer('theirs');
    await done;
    await vi.waitFor(() => expect(sent()).toHaveLength(3));
    expect(sent()[2]).toEqual(newer.body);
    await vi.waitFor(async () => expect(await stored()).toEqual([]));
    expect(get(offlineQueue)).toEqual([]);
  });
});
