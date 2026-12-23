// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { get, writable } from 'svelte/store';

const api = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() }));
vi.mock('../src/lib/api/client', async (orig) => ({ ...(await orig<object>()), api }));
vi.mock('../src/lib/stores/session', async (orig) => ({ ...(await orig<object>()), isUnlocked: writable(true), isAuthenticated: writable(true) }));

const { ApiError } = await import('../src/lib/api/client');
const { db } = await import('../src/lib/db/db');
const { httpErrorStore } = await import('../src/lib/stores/httpErrorStore');
const queue = await import('../src/lib/services/offlineQueue');
const { beginModeSwitch, finishModeSwitch } = await import('../src/lib/services/storageModeSwitch');
const { hasQueuedWrites, dropWritesAbout, enqueueOrThrow, enqueueRequest, flushOfflineQueue, heldReasons, heldWritesCount, offlineQueue, pendingWritesCount, dropHeldWrites, rejectedWritesStore, releaseHeldWrites, withQueueHeld } = queue;
const { sessionStore } = await import('../src/lib/stores/session');
const { hkdfMasterKey } = await import('./helpers/keys');
const { workspaceIdStore, workspaceStatusStore } = await import('../src/lib/stores/workspaceState');

const inBrowser = () => new ApiError(503, 'ERR_RESULTS_IN_BROWSER', 'Results stay in the browser.');
/** The account keeps its results in the browser: the server takes everything but results. */
const hybridServer = async (path: string) => {
  if (/\/(students|submissions|scores)/.test(path)) throw inBrowser();
};
const urls = () => get(offlineQueue).map((r) => r.url);
const sent = () => [...api.post.mock.calls, ...api.put.mock.calls, ...api.patch.mock.calls, ...api.delete.mock.calls].map((c) => c[0]);

describe('writes the server refuses because results stay in the browser', () => {
  beforeEach(async () => {
    Object.values(api).forEach((fn) => fn.mockReset().mockResolvedValue(undefined));
    const sessionKey = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(7), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey, sessionNonce: new Uint8Array(12) });
    offlineQueue.set([]);
    await vi.waitFor(async () => expect(await db.offlineQueue.count()).toBe(0));
    rejectedWritesStore.set({ count: 0, lastMessage: '', urls: [] });
    workspaceIdStore.set('w');
    workspaceStatusStore.set({ state: 'ok' });
    // The opened workspace replays by itself; that run must not meet the entries of the test.
    await flushOfflineQueue();
    finishModeSwitch();
  });

  it('stay stored, survive a reload and let later writes through', async () => {
    api.post.mockImplementation(hybridServer);
    api.put.mockImplementation(hybridServer);
    enqueueRequest('/exams/e/submissions', 'POST', { id: 's' });
    enqueueRequest('/exams/e/submissions/s/scores', 'PUT', { scores: [] });
    enqueueRequest('/exams/e', 'PATCH', { title: 'Neu' });
    await flushOfflineQueue();

    expect(sent()).toContain('/exams/e');
    expect(urls()).toEqual(['/exams/e/submissions', '/exams/e/submissions/s/scores']);
    expect(get(rejectedWritesStore).count).toBe(0);
    expect(get(heldWritesCount)).toBe(2);
    await vi.waitFor(async () => expect((await db.offlineQueue.toArray()).map((r) => r.held)).toEqual([true, true]));

    // Held writes are not sent again on their own.
    api.post.mockClear();
    await flushOfflineQueue();
    expect(api.post).not.toHaveBeenCalled();
  });

  it('are kept as held by a direct save, and block neither a move nor the count of waiting writes', () => {
    enqueueOrThrow(inBrowser(), '/exams/e/submissions', 'POST', { id: 's' });
    expect(get(heldWritesCount)).toBe(1);
    expect(get(pendingWritesCount)).toBe(0);
    // Another account's sign-in must still find the workspace protected.
    expect(hasQueuedWrites('w')).toBe(true);
    expect(() => beginModeSwitch('hybrid', 'all-server')).not.toThrow();
  });

  it('go out in their old order once the teacher sends them, a later write of the same row included', async () => {
    api.put.mockImplementation(hybridServer);
    enqueueRequest('/roster/students/p', 'PUT', { v: 1 });
    enqueueRequest('/roster/students/p', 'PUT', { v: 2 });
    await flushOfflineQueue();
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(get(heldWritesCount)).toBe(2);

    api.put.mockReset().mockResolvedValue(undefined);
    await releaseHeldWrites();
    expect(api.put.mock.calls.map((c) => c[1])).toEqual([{ v: 1 }, { v: 2 }]);
    expect(get(offlineQueue)).toEqual([]);
  });

  it.each([
    ['a submission', '/exams/e/submissions', 'POST', { id: 's' }, '/exams/e/submissions/s'],
    ['a student', '/exams/e/students', 'POST', { pseudonym_hmac: 'h' }, '/exams/e/students/h'],
    ['one score of a paper', '/exams/e/submissions/s/scores', 'PUT', { scores: [] }, '/exams/e/submissions/s/scores/x'],
    ['the grading of a paper', '/exams/e/submissions/s/scores', 'PUT', { scores: [] }, '/exams/e/submissions/s/grading'],
  ] as const)('keep a later delete of %s behind them, so sending them does not bring it back', async (_what, url, method, body, deleted) => {
    enqueueOrThrow(inBrowser(), url, method, body);
    enqueueRequest(deleted, 'DELETE');
    await flushOfflineQueue();
    expect(api.delete).not.toHaveBeenCalled();
    expect(get(heldWritesCount)).toBe(2);
    const order: string[] = [];
    for (const fn of [api.post, api.put, api.delete]) fn.mockImplementation(async (path: string) => {
      order.push(path);
    });
    await releaseHeldWrites();
    expect(order).toEqual([url, deleted]);
  });

  it('let a permanent delete through, which makes them void, and the delete of a whole exam', async () => {
    enqueueOrThrow(inBrowser(), '/exams/e/submissions', 'POST', { id: 's' });
    enqueueOrThrow(inBrowser(), '/exams/e/submissions/s/scores', 'PUT', { scores: [] });
    enqueueOrThrow(inBrowser(), '/exams/f/submissions', 'POST', { id: 't' });
    enqueueRequest('/exams/e/submissions/s?permanent=true', 'DELETE');
    enqueueRequest('/exams/f', 'DELETE');
    await flushOfflineQueue();
    expect(api.delete).toHaveBeenCalledTimes(2);
    expect(get(offlineQueue).map((r) => r.body)).toEqual([{ id: 't' }]);
  });

  it('hold back what needs their row, and nothing about another one', async () => {
    enqueueOrThrow(inBrowser(), '/exams/e/submissions', 'POST', { id: 's' });
    enqueueRequest('/exams/e/submissions', 'POST', { id: 'other' });
    enqueueRequest('/exams/e/submissions/s/score', 'PATCH', { total_score: 1 });
    await flushOfflineQueue();
    expect(api.post.mock.calls.map((c) => c[1])).toEqual([{ id: 'other' }]);
    expect(api.patch).not.toHaveBeenCalled();
    expect(get(heldWritesCount)).toBe(2);
  });

  it('are held again when the server still refuses them, and leave the queue only when discarded', async () => {
    api.post.mockImplementation(hybridServer);
    enqueueOrThrow(inBrowser(), '/exams/e/submissions', 'POST', { id: 's' });
    enqueueRequest('/exams/e', 'PATCH', {});
    api.patch.mockRejectedValue(new ApiError(0, 'ERR_NETWORK', 'offline'));
    await releaseHeldWrites();
    expect(get(heldWritesCount)).toBe(1);
    await dropHeldWrites();
    expect(urls()).toEqual(['/exams/e']);
    await vi.waitFor(async () => expect((await db.offlineQueue.toArray()).map((r) => r.url)).toEqual(['/exams/e']));
  });

  it.each([
    [404, 'ERR_SUBMISSION_NOT_FOUND'],
    [422, 'ERR_VALIDATION'],
    [409, 'ERR_SUBMISSION_EXISTS'],
  ])('stay with the reason when the server answers %i once the teacher sends them, and only the rest goes out', async (status, code) => {
    enqueueOrThrow(inBrowser(), '/exams/e/submissions', 'POST', { id: 's' });
    enqueueOrThrow(inBrowser(), '/exams/e/submissions/s/scores', 'PUT', { scores: [] });
    enqueueOrThrow(inBrowser(), '/exams/f/submissions', 'POST', { id: 't' });
    api.post.mockImplementation(async (path: string) => {
      if (path.startsWith('/exams/e/')) throw new ApiError(status, code, 'refused here');
    });
    await releaseHeldWrites();
    // The scores need the refused row, so they wait behind it unsent.
    expect(urls()).toEqual(['/exams/e/submissions', '/exams/e/submissions/s/scores']);
    expect(get(heldWritesCount)).toBe(2);
    expect(get(heldReasons).message).toBe('refused here');
    expect(get(rejectedWritesStore).count).toBe(0);
    await vi.waitFor(async () => expect((await db.offlineQueue.toArray()).map((r) => r.held)).toEqual([true, true]));

    api.post.mockReset().mockResolvedValue(undefined);
    await releaseHeldWrites();
    expect(get(offlineQueue)).toEqual([]);
    expect(get(heldReasons).message).toBe('');
  });

  it('stay when the connection drops while they are sent and the server refuses them later', async () => {
    enqueueOrThrow(inBrowser(), '/exams/e/submissions/s/scores', 'PUT', { scores: [] });
    api.put.mockRejectedValueOnce(new ApiError(0, 'ERR_NETWORK', 'offline')).mockRejectedValueOnce(new ApiError(404, 'ERR_SUBMISSION_NOT_FOUND', 'gone'));
    await releaseHeldWrites();
    expect(get(heldWritesCount)).toBe(0);
    await flushOfflineQueue();
    expect(get(heldWritesCount)).toBe(1);
    expect(get(heldReasons).message).toBe('gone');
  });

  it('wait as well when results on the server are switched off for the account', async () => {
    const off = new ApiError(403, 'ERR_FEATURE_NOT_ALLOWED', 'off');
    api.put.mockRejectedValue(off);
    enqueueRequest('/exams/e/submissions/s/scores', 'PUT', { scores: [] });
    enqueueRequest('/exams/e', 'PATCH', {});
    await flushOfflineQueue();
    enqueueOrThrow(off, '/exams/e/submissions/t/scores', 'PUT', { scores: [] });
    expect(urls()).toEqual(['/exams/e/submissions/s/scores', '/exams/e/submissions/t/scores']);
    expect(get(heldWritesCount)).toBe(2);
    expect(get(rejectedWritesStore).count).toBe(0);
    const reasons = { storage: true, erasure: false, modules: [], message: '' };
    expect(get(heldReasons)).toEqual(reasons);
    await releaseHeldWrites();
    expect(get(heldReasons)).toEqual(reasons);
  });

  describe.each([
    ['scans', '/exams/e/submissions', 'POST', { id: 's', scan_ciphertext_b64: 'x' }],
    ['participation', '/participation/notes/n', 'PUT', {}],
    ['gradebook', '/gradebook/items/i', 'PUT', {}],
    ['courses', '/roster/students/p', 'PUT', {}],
  ] as const)('with the module %s blocked', (module, url, method, body) => {
    const blocked = () => new ApiError(403, 'ERR_FEATURE_NOT_ALLOWED', 'off', null, { detail: { message: 'off', module } });

    it('show the error of a direct save and queue nothing', () => {
      const shown = vi.spyOn(httpErrorStore, 'showError').mockImplementation(() => {});
      expect(() => enqueueOrThrow(blocked(), url, method, body)).toThrow('off');
      expect(shown).toHaveBeenCalledWith(403, 'off', 'ERR_FEATURE_NOT_ALLOWED');
      shown.mockRestore();
      expect(get(offlineQueue)).toEqual([]);
    });

    it('keep a queued write and name the module, also after sending it again', async () => {
      for (const fn of [api.post, api.put]) fn.mockImplementation(async () => {
        throw blocked();
      });
      enqueueRequest(url, method, body);
      await flushOfflineQueue();
      const reasons = { storage: false, erasure: false, modules: [module], message: '' };
      expect(get(heldReasons)).toEqual(reasons);
      await releaseHeldWrites();
      expect(get(heldReasons)).toEqual(reasons);
      expect(get(heldWritesCount)).toBe(1);
      expect(get(rejectedWritesStore).count).toBe(0);
    });
  });

  it('are dropped with an erased student, and only theirs', async () => {
    const hold = (url: string, method: 'POST' | 'PUT', body: unknown) => enqueueOrThrow(inBrowser(), url, method, body);
    hold('/exams/e/students', 'POST', { pseudonym_hmac: 'hmac-a' });
    hold('/exams/e/submissions', 'POST', { id: 'sub-a', pseudonym_hmac: 'hmac-a' });
    hold('/exams/e/submissions/sub-a/scores', 'PUT', { scores: [] });
    hold('/exams/e/submissions/sub-b/scores', 'PUT', { scores: [] });
    // Waiting ones go too; the erasure's own delete and a value that only contains the id stay.
    enqueueRequest('/exams/e/submissions/sub-a/score', 'PATCH', { total_score: 1 });
    enqueueRequest('/exams/e/submissions/sub-a?permanent=true', 'DELETE');
    enqueueRequest('/exams/e', 'PATCH', { title: 'about hmac-a' });
    await withQueueHeld(() => dropWritesAbout(['hmac-a']));
    const left = ['/exams/e/submissions/sub-b/scores', '/exams/e/submissions/sub-a?permanent=true', '/exams/e'];
    expect(urls()).toEqual(left);
    await vi.waitFor(async () => expect((await db.offlineQueue.orderBy('timestamp').toArray()).map((r) => r.url)).toEqual(left));
  });
});
