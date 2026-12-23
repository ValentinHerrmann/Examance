// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';

const send = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => undefined));
vi.mock('../src/lib/api/client', async (orig) => ({ ...(await orig<object>()), api: { post: send, put: send, patch: send, delete: send, get: vi.fn() } }));

import { hkdfMasterKey } from './helpers/keys';

/** A fresh page load on the same browser storage; *sealed*: of the release that stores new entries in the sealed table. */
async function openTab(sealed = true) {
  vi.resetModules();
  vi.doMock('../src/lib/services/queueTarget', () => ({ STORES_SEALED: sealed }));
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

const clean = async () => {
  const { db } = await openTab();
  await Promise.all([db.offlineQueue.clear(), db.sealedQueue.clear()]);
  localStorage.clear();
  sessionStorage.clear();
  send.mockReset().mockResolvedValue(undefined);
};

describe('queued writes at rest', () => {
  beforeEach(clean);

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

const PLACES = { table: false, sealedTable: true } as const;
type Place = keyof typeof PLACES;
/** The Web Lock all tabs share (jsdom has none). */
function shareLock() {
  let last: Promise<unknown> = Promise.resolve();
  const request = (name: string, a: unknown, b?: unknown) => {
    const op = (b ?? a) as (lock: unknown) => Promise<unknown>;
    if (name !== 'examance-offline-queue') return Promise.resolve(op({ name }));
    const run = last.then(() => op({ name }));
    last = run.catch(() => undefined);
    return run;
  };
  Object.defineProperty(navigator, 'locks', { configurable: true, value: { request } });
}

describe('tabs of two neighbouring releases on one browser', () => {
  let server: string[] = [];
  const online = () => send.mockReset().mockImplementation(async (_url, body) => {
    server.push((body as { title: string }).title);
    return undefined;
  });
  const open = async (place: Place) => {
    const tab = await openTab(PLACES[place]);
    await tab.unlock();
    await tab.own();
    const edit = async (title: string) => {
      tab.queue.enqueueRequest('/exams/e', 'PATCH', { title });
      await tab.queue.queueStored();
      // The order is the time of the edit; nobody edits in two tabs within one millisecond.
      await new Promise((resolve) => setTimeout(resolve, 5));
    };
    return { ...tab, edit };
  };
  const counts = async (tab: Awaited<ReturnType<typeof open>>) => [await tab.db.offlineQueue.count(), await tab.db.sealedQueue.count()];

  beforeEach(async () => {
    await clean();
    shareLock();
    server = [];
    send.mockReset().mockRejectedValue(offline);
  });
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'locks');
  });

  const PAIRS = [['table', 'sealedTable'], ['sealedTable', 'table']] as const;
  const RUNS = PAIRS.flatMap(([first, second]) => (['first', 'second'] as const).flatMap((sender) => [true, false].map((looks) => ({ first, second, sender, looks }))));
  it.each(RUNS)('edits in $first, $second and $first again go out in the order they were made (the $sender tab sends, read in between: $looks)', async ({ first, second, sender, looks }) => {
    const tabs = { first: await open(first), second: await open(second) };
    await tabs.first.edit('1');
    await tabs.second.edit('2');
    await tabs.first.edit('3');
    if (looks) {
      // Each tab reads the queue once more while offline, which may move entries.
      await tabs.second.queue.flushOfflineQueue();
      await tabs.first.queue.flushOfflineQueue();
    }
    online();
    await tabs[sender].queue.flushOfflineQueue();
    expect(server).toEqual(['1', '2', '3']);
    await tabs.first.queue.flushOfflineQueue();
    await tabs.second.queue.flushOfflineQueue();
    expect(server).toHaveLength(3);
    expect(await counts(tabs.first)).toEqual([0, 0]);
  });

  it.each(['table', 'sealedTable'] as const)('a held write set aside by one tab is released in the other (%s first)', async (first) => {
    const a = await open(first);
    const b = await open(first === 'table' ? 'sealedTable' : 'table');
    await a.edit('1');
    send.mockReset().mockRejectedValue(Object.assign(new Error('x'), { status: 409, code: 'ERR_RESULTS_IN_BROWSER' }));
    await b.queue.flushOfflineQueue();
    await a.queue.flushOfflineQueue();
    expect([get(a.queue.heldWritesCount), get(b.queue.heldWritesCount)]).toEqual([1, 1]);
    await a.edit('2');
    online();
    await a.queue.releaseHeldWrites();
    await b.queue.flushOfflineQueue();
    expect(server).toEqual(['1', '2']);
    expect(await counts(a)).toEqual([0, 0]);
  });

  it('one release back: everything waiting is seen, counted, sent in order and stays as protected as it was', async () => {
    const later = await open('sealedTable');
    await later.edit('1');
    await later.edit('2');
    const back = await open('table');
    expect([get(back.queue.pendingWritesCount), back.queue.hasQueuedWrites('w')]).toEqual([2, true]);
    await back.edit('3');
    expect(await counts(back)).toEqual([1, 2]);
    back.queue.rewriteQueued((req) => ({ url: req.url, body: { title: `${(req.body as { title: string }).title}!` } }));
    await back.queue.queueStored();
    expect(await counts(back)).toEqual([1, 2]);
    online();
    await back.queue.flushOfflineQueue();
    expect(server).toEqual(['1!', '2!', '3!']);
    expect(await counts(back)).toEqual([0, 0]);
  });

  it('one release back: a different account neither sends nor removes what waits', async () => {
    await (await open('sealedTable')).edit('1');
    const other = await openTab(false);
    await other.unlock(8, 'other');
    online();
    await other.own();
    expect(server).toEqual([]);
    expect(other.queue.hasQueuedWrites('w')).toBe(true);
    const back = await open('table');
    await back.queue.flushOfflineQueue();
    expect(server).toEqual(['1']);
  });

  it('an erasure finds what names the person in both tables', async () => {
    const later = await open('sealedTable');
    later.queue.enqueueRequest('/exams/e/submissions', 'POST', { id: 's1', pseudonym_hmac: 'p' });
    await later.queue.queueStored();
    const tab = await open('table');
    tab.queue.enqueueRequest('/exams/e/submissions/s1', 'PATCH', { title: 'x' });
    await tab.edit('rest');
    await tab.queue.withQueueHeld(() => tab.queue.dropWritesAbout(['p', 's1']));
    await tab.queue.queueStored();
    expect(await counts(tab)).toEqual([1, 0]);
  });
});
