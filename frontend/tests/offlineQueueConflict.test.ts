// @vitest-environment jsdom
import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { get, writable, type Writable } from 'svelte/store';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api/client', () => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));
vi.mock('../src/lib/stores/session', async (orig) => ({ ...(await orig<object>()), isUnlocked: writable(true), isAuthenticated: writable(true) }));

const { api } = await import('../src/lib/api/client');
const { db } = await import('../src/lib/db/db');
const { flushOfflineQueue, offlineQueue, queueStored: flushed, undecidedWritesCount } = await import('../src/lib/services/offlineQueue');
const { dialogQueue, dismissAllDialogs } = await import('../src/lib/stores/appDialogs');
const { isUnlocked, sessionStore } = (await import('../src/lib/stores/session')) as unknown as Omit<typeof import('../src/lib/stores/session'), 'isUnlocked'> & { isUnlocked: Writable<boolean> };
const { hkdfMasterKey } = await import('./helpers/keys');
const { workspaceIdStore, workspaceStatusStore } = await import('../src/lib/stores/workspaceState');
import type { QueuedRequest } from '../src/lib/db/schema';
import type { SaveConflictChoice } from '../src/lib/stores/appDialogs';

const stale = () => Object.assign(new Error('changed'), { status: 412, code: 'ERR_SEALED_ROW_STALE' });
const older: QueuedRequest = { id: 'q1', url: '/x/1', method: 'PATCH', body: { name: 'A', expected_updated_at: 't1' }, timestamp: 1, workspaceId: 'w' };
const newer: QueuedRequest = { id: 'q2', url: '/x/1', method: 'PATCH', body: { name: 'B' }, timestamp: 2, workspaceId: 'w' };

const scores = (iv: string, seenIv?: string) => ({ scores: [{ exercise_id: 'a', payload_ciphertext_b64: 'ct', payload_iv_b64: iv, ...(seenIv ? { if_payload_iv_b64: seenIv } : {}) }] });
const sheetSave: QueuedRequest = { id: 'q3', url: '/exams/e/submissions/s/scores', method: 'PUT', body: scores('iv1', 'iv0'), timestamp: 3, workspaceId: 'w' };

async function answer(choice: SaveConflictChoice | null) {
  await vi.waitFor(() => expect(get(dialogQueue)[0]?.kind).toBe('saveConflict'));
  const [request] = get(dialogQueue);
  dialogQueue.set([]);
  if (request?.kind === 'saveConflict') request.settle(choice);
}

/** What a reload would find, opened. */
const stored = async () => {
  const rows = await db.sealedQueue.orderBy('timestamp').toArray();
  await flushed();
  const memory = new Map(get(offlineQueue).map((req) => [req.id, req]));
  return rows.map(({ ct: _ct, iv: _iv, ...row }) => ({ ...row, body: memory.get(row.id)?.body }));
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

  it('counts what waits for the answer until there is one', async () => {
    expect(get(undecidedWritesCount)).toBe(0);
    await deferConflict();
    expect(get(undecidedWritesCount)).toBe(2);
    vi.mocked(api.patch).mockRejectedValueOnce(stale());
    const done = flushOfflineQueue({ ask: true });
    await answer('mine');
    await done;
    await vi.waitFor(() => expect(get(undecidedWritesCount)).toBe(0));
  });

  it('the question outlives a page change; a lock closes it unanswered', async () => {
    vi.mocked(api.patch).mockRejectedValueOnce(stale());
    offlineQueue.set([older, newer]);
    await flushOfflineQueue();
    dismissAllDialogs({ navigated: true });
    expect(get(dialogQueue)).toHaveLength(1);
    dismissAllDialogs();
    await vi.waitFor(async () => expect(await stored()).toEqual([{ ...older, awaitingDecision: true }, newer]));
    expect(sent()).toEqual([older.body]);
  });

  it('asks nothing when the session was locked while the write was on its way', async () => {
    vi.mocked(api.patch).mockImplementationOnce(async () => {
      isUnlocked.set(false);
      throw stale();
    });
    offlineQueue.set([older]);
    await flushOfflineQueue();
    isUnlocked.set(true);
    expect(get(dialogQueue)).toEqual([]);
    expect(get(offlineQueue)).toEqual([{ ...older, awaitingDecision: true }]);
  });

  it('waits with the question until a storage mode is chosen', async () => {
    vi.mocked(api.patch).mockRejectedValue(stale());
    offlineQueue.set([older]);
    workspaceStatusStore.set({ state: 'needs-choice' });
    await flushOfflineQueue();
    expect(get(offlineQueue)[0]?.awaitingDecision).toBe(true);
    expect(get(dialogQueue)).toEqual([]);
    workspaceStatusStore.set({ state: 'ok' });
    await answer(null);
  });

  it('a decision asked for during a background replay is not swallowed by it', async () => {
    await deferConflict();
    vi.mocked(api.patch).mockRejectedValueOnce(stale());
    void flushOfflineQueue();
    void flushOfflineQueue({ ask: true });
    await answer(null);
  });

  it.each(['mine', 'theirs'] as const)('an answer to a question settled in another tab changes nothing (%s)', async (choice) => {
    vi.mocked(api.put).mockRejectedValueOnce(stale());
    offlineQueue.set([sheetSave]);
    await flushOfflineQueue();
    // The other tab kept its changes (the flag and the precondition are gone), then the paper was graded further.
    const settled = [{ ...sheetSave, body: scores('iv1') }, { ...sheetSave, id: 'q4', body: scores('iv2', 'iv1'), timestamp: 4 }];
    vi.mocked(api.put).mockReset().mockRejectedValue(Object.assign(new Error('down'), { status: 503 }));
    offlineQueue.set(settled);
    await answer(choice);
    await flushOfflineQueue();
    expect(get(dialogQueue)).toEqual([]);
    expect(get(offlineQueue)).toEqual(settled);
  });

  it('closes an open question when a storage mode must be chosen, but not the one asked then', async () => {
    vi.mocked(api.patch).mockRejectedValue(stale());
    offlineQueue.set([older]);
    await flushOfflineQueue();
    expect(get(dialogQueue)).toHaveLength(1);
    workspaceStatusStore.set({ state: 'needs-choice' });
    expect(get(dialogQueue)).toEqual([]);
    await flushOfflineQueue({ ask: true });
    expect(get(dialogQueue)).toHaveLength(1);
    workspaceStatusStore.set({ state: 'needs-choice' });
    expect(get(dialogQueue)).toHaveLength(1);
    workspaceStatusStore.set({ state: 'ok' });
    await answer(null);
  });
});
