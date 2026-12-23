// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';

const send = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => undefined));
vi.mock('../src/lib/api/client', async (orig) => ({ ...(await orig<object>()), api: { post: send, put: send, patch: send, delete: send, get: vi.fn() } }));

import { hkdfMasterKey } from './helpers/keys';

/** A fresh page load on the same browser storage. */
async function openTab() {
  vi.resetModules();
  const [{ db }, queue, { sessionStore }, state] = await Promise.all([
    import('../src/lib/db/db'),
    import('../src/lib/services/offlineQueue'),
    import('../src/lib/stores/session'),
    import('../src/lib/stores/workspaceState'),
  ]);
  const unlock = async (fill = 7, workspaceId = 'w') => {
    const sessionKey = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(fill), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    state.workspaceIdStore.set(workspaceId);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey, sessionNonce: new Uint8Array(12), email: 'a@b.de' });
  };
  /** The owner check passed; this also replays. */
  const own = async () => {
    state.workspaceStatusStore.set({ state: 'ok' });
    await queue.flushOfflineQueue();
  };
  return { db, queue, sessionStore, state, unlock, own, bodies: () => get(queue.offlineQueue).map((r) => r.body) };
}

/** Everything the queue left on disk, as text. */
async function atRest(db: Awaited<ReturnType<typeof openTab>>['db']): Promise<string> {
  const rows = [...(await db.offlineQueue.toArray()), ...(await db.sealedQueue.toArray())];
  const text = (bytes?: Uint8Array) => (bytes ? new TextDecoder('latin1').decode(bytes) : '');
  return JSON.stringify(rows) + rows.map((r) => text((r as { ct?: Uint8Array }).ct)).join('') + (localStorage.getItem('bg_offline_queue') ?? '');
}

const EXAM = { id: 'exam-1', title: 'Geheimer Titel' };
const offline = Object.assign(new Error('offline'), { status: 0, code: 'ERR_NETWORK' });
const sent = () => send.mock.calls.map(([url, body]) => [url, body]);

describe('queued writes at rest', () => {
  beforeEach(async () => {
    const { db } = await openTab();
    await Promise.all([db.offlineQueue.clear(), db.sealedQueue.clear()]);
    localStorage.clear();
    sessionStorage.clear();
    send.mockReset().mockResolvedValue(undefined);
  });

  it('are sealed, survive an immediate lock and a reload, and are sent once', async () => {
    const tab = await openTab();
    await tab.unlock();
    tab.queue.enqueueRequest('/exams', 'POST', EXAM);
    tab.queue.enqueueRequest('/exams/exam-1', 'DELETE');
    tab.sessionStore.lock();
    await tab.queue.queueStored();
    await vi.waitFor(() => expect(tab.bodies()).toEqual([undefined, undefined]));
    expect(await atRest(tab.db)).not.toContain('Geheimer');
    expect(await tab.db.sealedQueue.count()).toBe(2);

    const next = await openTab();
    await vi.waitFor(() => expect(get(next.queue.offlineQueue)).toHaveLength(2));
    // Readable without a key: which exam still waits for its creation.
    expect(get(next.queue.offlineQueue)[0]).toMatchObject({ url: '/exams', rowId: 'exam-1', closed: true });
    await next.queue.flushOfflineQueue();
    expect(sent()).toEqual([]);

    await next.unlock();
    await next.own();
    expect(sent()).toEqual([['/exams', EXAM], ['/exams/exam-1', expect.anything()]]);
    expect(await next.db.sealedQueue.count()).toBe(0);
    await next.queue.flushOfflineQueue();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('a save that fails just after the lock is stored sealed', async () => {
    const tab = await openTab();
    await tab.unlock();
    tab.sessionStore.lock();
    tab.queue.enqueueRequest('/exams', 'POST', EXAM);
    await tab.queue.queueStored();
    expect(await tab.db.sealedQueue.count()).toBe(1);
    expect(await atRest(tab.db)).not.toContain('Geheimer');
    const next = await openTab();
    await next.unlock();
    await next.own();
    expect(sent()).toEqual([['/exams', EXAM]]);
  });

  it('entries from the other two places move in once the owner is confirmed, in their order', async () => {
    const first = await openTab();
    localStorage.setItem('bg_offline_queue', JSON.stringify([{ id: 'old-1', url: '/exams/a', method: 'PATCH', body: { title: 'Geheimer A' }, timestamp: 1 }]));
    await first.db.offlineQueue.put({ id: 'old-2', url: '/exams/b', method: 'PATCH', body: { title: 'Geheimer B' }, timestamp: 2, workspaceId: 'w' });
    send.mockRejectedValue(offline);

    const tab = await openTab();
    await tab.unlock();
    await tab.queue.flushOfflineQueue();
    // Not proven yet whose they are: untouched.
    expect(await tab.db.offlineQueue.count()).toBe(1);
    tab.queue.stampUnboundQueueEntries('w');
    // The account's mode still loads: the stamp alone is not stored yet.
    await tab.queue.queueStored();
    await tab.own();
    expect(await tab.db.offlineQueue.count()).toBe(0);
    expect(await atRest(tab.db)).not.toContain('Geheimer');
    expect(await tab.db.sealedQueue.count()).toBe(2);

    send.mockReset().mockResolvedValue(undefined);
    const next = await openTab();
    await next.unlock();
    await next.own();
    expect(sent().map(([url]) => url)).toEqual(['/exams/a', '/exams/b']);
  });

  it('entries of another workspace stay as they are and are never sent', async () => {
    const first = await openTab();
    await first.db.offlineQueue.put({ id: 'theirs', url: '/exams/x', method: 'PATCH', body: { title: 'T' }, timestamp: 1, workspaceId: 'other' });
    const tab = await openTab();
    await tab.unlock();
    await tab.own();
    expect(await tab.db.offlineQueue.toArray()).toMatchObject([{ id: 'theirs', body: { title: 'T' } }]);
    expect(await tab.db.sealedQueue.count()).toBe(0);
    expect(send).not.toHaveBeenCalled();
    expect(get(tab.queue.unreadableWritesCount)).toBe(0);
  });

  it('what the key does not open stays, is counted, holds nothing back and goes only when discarded', async () => {
    const before = await openTab();
    await before.unlock(7);
    before.queue.enqueueRequest('/exams/a', 'PATCH', { title: 'A' });
    await before.queue.queueStored();

    const tab = await openTab();
    await tab.unlock(8);
    tab.queue.enqueueRequest('/exams/b', 'PATCH', { title: 'B' });
    await tab.own();
    expect(sent()).toEqual([['/exams/b', { title: 'B' }]]);
    expect(await tab.db.sealedQueue.count()).toBe(1);
    expect([get(tab.queue.unreadableWritesCount), get(tab.queue.pendingWritesCount)]).toEqual([1, 0]);
    await tab.queue.dropUnreadableWrites();
    expect(await tab.db.sealedQueue.count()).toBe(0);
    expect(get(tab.queue.unreadableWritesCount)).toBe(0);
  });

  it('two tabs: what one has sent does not come back through the other, open or locked', async () => {
    send.mockRejectedValue(offline);
    const a = await openTab();
    await a.unlock();
    await a.own();
    a.queue.enqueueRequest('/exams/a', 'PATCH', { title: 'A' });
    await a.queue.queueStored();
    const b = await openTab();
    await b.unlock();
    await b.own();
    expect(get(b.queue.offlineQueue)).toHaveLength(1);

    send.mockReset().mockResolvedValue(undefined);
    await a.queue.flushOfflineQueue();
    expect(send).toHaveBeenCalledTimes(1);
    // b still holds the entry: it changes it, locks, unlocks and replays.
    b.queue.rewriteQueued(() => ({ url: '/exams/a2', body: { title: 'A2' } }));
    b.sessionStore.lock();
    await b.queue.queueStored();
    expect(await b.db.sealedQueue.count()).toBe(0);
    await b.unlock();
    await b.queue.flushOfflineQueue();
    expect(get(b.queue.offlineQueue)).toEqual([]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('a changed flag or path of a closed entry keeps its body', async () => {
    const tab = await openTab();
    await tab.unlock();
    tab.queue.enqueueRequest('/exams/e/submissions', 'POST', { id: 's1' }, undefined, { kind: 'storage' });
    tab.sessionStore.lock();
    await tab.queue.queueStored();
    tab.queue.rewriteQueued((req) => ({ url: '/exams/e/papers', body: req.body }));
    await tab.queue.queueStored();
    await tab.unlock();
    await tab.queue.withQueueHeld(() => {});
    expect(get(tab.queue.offlineQueue)).toMatchObject([{ url: '/exams/e/papers', body: { id: 's1' }, held: true }]);
  });

  it('a full storage keeps the write in this tab', async () => {
    const tab = await openTab();
    await tab.unlock();
    const put = vi.spyOn(tab.db.sealedQueue, 'bulkPut').mockRejectedValue(new Error('QuotaExceeded'));
    tab.queue.enqueueRequest('/exams', 'POST', EXAM);
    await tab.queue.queueStored();
    tab.sessionStore.lock();
    await tab.queue.queueStored();
    expect(tab.bodies()).toEqual([EXAM]);
    put.mockRestore();
    await tab.unlock();
    await tab.own();
    expect(sent()).toEqual([['/exams', EXAM]]);
  });
});
