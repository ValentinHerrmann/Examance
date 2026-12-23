// @vitest-environment jsdom
import 'fake-indexeddb/auto'; // In-memory IndexedDB, before the Dexie module
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';

const api = { post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() };
vi.mock('../src/lib/api/client', async (original) => ({ ...(await original<object>()), api }));
vi.mock('../src/lib/stores/session', async (original) => ({ ...(await original<object>()), isUnlocked: { subscribe: (run: (v: boolean) => void) => (run(true), () => {}) }, isAuthenticated: { subscribe: (run: (v: boolean) => void) => (run(true), () => {}) } }));

const { ApiError } = await import('../src/lib/api/client');
const { db } = await import('../src/lib/db/db');
const { translate } = await import('../src/lib/i18n');
const { enqueueRequest, flushOfflineQueue, heldReasons, heldWritesCount, offlineQueue, rejectedWritesStore, releaseHeldWrites } = await import('../src/lib/services/offlineQueue');
const { workspaceIdStore, workspaceStatusStore } = await import('../src/lib/stores/workspaceState');

const { sessionStore } = await import('../src/lib/stores/session');
const { hkdfMasterKey } = await import('./helpers/keys');

const HOUR = 3_600_000;
const erasedSince = () => new ApiError(409, 'ERR_ERASED_SINCE', 'A student was deleted.');
const personErased = () => new ApiError(410, 'ERR_PERSON_ERASED', 'This person was deleted.');
type Call = [string, unknown, { headers: Record<string, string> }];
const waited = (call: unknown[]) => (call as Call)[2].headers['X-Waiting-Ms'];

/** As the server: refuses seats and teams that name their waiting time. */
const asksAboutSeats = async (_path: string, _body: unknown, opts: Call[2]) => {
  if (opts.headers['X-Waiting-Ms'] !== undefined) throw erasedSince();
};

describe('changes that waited while a person was erased', () => {
  let now = Date.UTC(2026, 11, 1);

  beforeEach(async () => {
    vi.spyOn(Date, 'now').mockImplementation(() => now);
    Object.values(api).forEach((fn) => fn.mockReset().mockResolvedValue(undefined));
    offlineQueue.set([]);
    await vi.waitFor(async () => expect(await db.sealedQueue.count()).toBe(0));
    rejectedWritesStore.set({ count: 0, lastMessage: '', urls: [] });
    workspaceIdStore.set('w');
    const sessionKey = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(7), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey, sessionNonce: new Uint8Array(12) });
    workspaceStatusStore.set({ state: 'ok' });
    await flushOfflineQueue();
  });
  afterEach(() => {
    vi.restoreAllMocks();
    now += 24 * HOUR;
  });

  it('are sent with the time they waited, whatever the device clock says', async () => {
    enqueueRequest('/exams/e/students', 'POST', { pseudonym_hmac: 'h' }, { 'X-Results-Write': 'move' });
    now += 2 * HOUR;
    enqueueRequest('/exams/e/students/i?permanent=true', 'DELETE');
    now += HOUR;
    await flushOfflineQueue();
    expect(waited(api.post.mock.calls[0])).toBe(String(3 * HOUR));
    expect((api.post.mock.calls[0] as Call)[2].headers['X-Results-Write']).toBe('move');
    expect((api.delete.mock.calls[0] as [string, Call[2]])[1].headers['X-Waiting-Ms']).toBe(String(HOUR));
  });

  it('count as just made when the clock was set back meanwhile', async () => {
    enqueueRequest('/exams/e/students', 'POST', { pseudonym_hmac: 'h' });
    now -= HOUR;
    await flushOfflineQueue();
    expect(waited(api.post.mock.calls[0])).toBe('0');
  });

  it('answered with ERR_PERSON_ERASED show a message; the rest goes out', async () => {
    api.post.mockRejectedValue(personErased());
    enqueueRequest('/exams/e/students', 'POST', { pseudonym_hmac: 'h' });
    enqueueRequest('/exams/e', 'PATCH', { title: 'Neu' });
    await flushOfflineQueue();
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(get(offlineQueue)).toEqual([]);
    expect(get(rejectedWritesStore)).toEqual({ count: 1, lastMessage: translate('errors.code.ERR_PERSON_ERASED'), urls: ['/exams/e/students'] });
  });

  it('name the deletion as the reason although papers and points answer 404 after it', async () => {
    api.post.mockImplementation(async (path: string) => {
      throw path.endsWith('/students') ? personErased() : new ApiError(404, 'ERR_SUBMISSION_NOT_FOUND', 'Submission not found.');
    });
    enqueueRequest('/exams/e/students', 'POST', { pseudonym_hmac: 'h' });
    enqueueRequest('/exams/e/submissions', 'POST', { id: 's' });
    await flushOfflineQueue();
    enqueueRequest('/exams/e/submissions/s/scores', 'POST', { points: 1 });
    await flushOfflineQueue();
    const erased = translate('errors.code.ERR_PERSON_ERASED');
    expect(get(rejectedWritesStore)).toEqual({ count: 3, lastMessage: erased, urls: ['/exams/e/students', '/exams/e/submissions', '/exams/e/submissions/s/scores'] });
  });

  it('wait for the teacher when they hold seats or teams, and go out once confirmed, later ones of the same course included', async () => {
    api.patch.mockImplementation(asksAboutSeats);
    api.put.mockImplementation(asksAboutSeats);
    enqueueRequest('/courses/c', 'PATCH', { details: 1 });
    enqueueRequest('/gradebook/items/i', 'PUT', { v: 1 });
    enqueueRequest('/courses/c', 'PATCH', { details: 2 });
    now += HOUR;
    await flushOfflineQueue();
    expect(get(heldWritesCount)).toBe(3);
    expect(get(heldReasons)).toMatchObject({ erasure: true, storage: false, message: '' });
    expect(get(rejectedWritesStore).count).toBe(0);
    await vi.waitFor(async () => expect((await db.sealedQueue.toArray()).map((r) => r.held)).toEqual([true, true, true]));

    api.patch.mockClear();
    await releaseHeldWrites();
    expect(api.patch.mock.calls.map((c) => c[1])).toEqual([{ details: 1 }, { details: 2 }]);
    expect(get(offlineQueue)).toEqual([]);
  });

  it.each([
    ['grades on a new grade item', ['/gradebook/items/i', 'PUT', { v: 1 }], [['/gradebook/entries/e1', { item_id: 'i', student_id: 's1' }], ['/gradebook/entries/e2', { item_id: 'i', student_id: 's2' }]]],
    ['enrolments and notes of a new course', ['/courses', 'POST', { id: 'i', details: 1 }], [['/roster/enrolments/e1', { course_id: 'i', student_id: 's1' }], ['/participation/notes/n1', { course_id: 'i', student_id: 's1' }]]],
  ] as const)('%s wait with it and follow it in order', async (_what, [url, method, body], dependents) => {
    const stored = new Set<string>();
    const order: string[] = [];
    const server = async (path: string, sent: Record<string, unknown>, opts: Call[2]) => {
      if (path === url) await asksAboutSeats(path, sent, opts);
      else if (!stored.has('i')) throw new ApiError(404, 'ERR_NOT_FOUND', 'missing');
      stored.add('i');
      order.push(path);
    };
    api.post.mockImplementation(server);
    api.put.mockImplementation(server);
    enqueueRequest(url, method, body);
    for (const [path, row] of dependents) enqueueRequest(path, 'PUT', row);
    enqueueRequest('/gradebook/entries/gone', 'PUT', { item_id: 'deleted-item' });
    now += HOUR;
    await flushOfflineQueue();
    // Only the one whose item is nowhere is given up.
    expect(get(rejectedWritesStore).count).toBe(1);
    expect(get(offlineQueue).map((r) => r.url)).toEqual([url, ...dependents.map(([path]) => path)]);
    expect(get(heldWritesCount)).toBe(3);
    await releaseHeldWrites();
    expect(order).toEqual([url, ...dependents.map(([path]) => path)]);
    expect(get(offlineQueue)).toEqual([]);
  });

  it('grades on an item that exists go out while its change waits', async () => {
    api.put.mockImplementation(async (path: string, sent: unknown, opts: Call[2]) => (path.startsWith('/gradebook/items/') ? asksAboutSeats(path, sent, opts) : undefined));
    enqueueRequest('/gradebook/items/i', 'PUT', { v: 1 });
    enqueueRequest('/gradebook/entries/e', 'PUT', { item_id: 'i' });
    await flushOfflineQueue();
    expect(get(offlineQueue).map((r) => r.url)).toEqual(['/gradebook/items/i']);
  });

  it('a confirmation of seats never creates an erased person', async () => {
    api.patch.mockImplementation(asksAboutSeats);
    enqueueRequest('/courses/c', 'PATCH', { details: 1 });
    await flushOfflineQueue();
    offlineQueue.update((q) => [...q, { id: 'held', url: '/exams/e/students', method: 'POST', body: { pseudonym_hmac: 'h' }, timestamp: now, workspaceId: 'w', held: true, heldReason: { kind: 'storage' } }]);
    now += HOUR;
    api.post.mockRejectedValue(personErased());
    await releaseHeldWrites();
    expect(waited(api.post.mock.calls[0])).toBe(String(HOUR));
    // Dropped although it was sent on purpose: kept, it would hold the person's data.
    expect(get(offlineQueue)).toEqual([]);
    expect(get(rejectedWritesStore).count).toBe(1);
  });
});
