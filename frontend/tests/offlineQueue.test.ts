import { get } from 'svelte/store';
import { describe, expect, it, vi } from 'vitest';
import { isTransientError, offlineQueue, replayOutcome, settleQueuedConflicts, type QueuedRequest } from '../src/lib/services/offlineQueue';
import { dialogQueue, type SaveConflictChoice } from '../src/lib/stores/appDialogs';

const apiError = (status: number, code = 'ERR_UNKNOWN') => Object.assign(new Error(code), { status, code });

describe('offline queue error classes', () => {
  it('queues only failures a replay can fix', () => {
    expect(isTransientError(apiError(0, 'ERR_NETWORK'))).toBe(true);
    expect(isTransientError(apiError(503))).toBe(true);
    expect(isTransientError(apiError(429))).toBe(true);
    expect(isTransientError(apiError(400))).toBe(false);
    expect(isTransientError(apiError(409))).toBe(false);
    expect(isTransientError(new TypeError('bug'))).toBe(false);
  });

  it('keeps entries on auth and server trouble, drops what landed or was refused', () => {
    expect(replayOutcome({ method: 'PUT' }, apiError(502))).toBe('keep');
    expect(replayOutcome({ method: 'PUT' }, apiError(401))).toBe('keep');
    expect(replayOutcome({ method: 'PUT' }, apiError(403, 'ERR_MFA_REQUIRED'))).toBe('keep');
    expect(replayOutcome({ method: 'POST' }, apiError(0, 'ERR_NETWORK'))).toBe('keep');
    expect(replayOutcome({ method: 'POST' }, apiError(409))).toBe('applied');
    expect(replayOutcome({ method: 'DELETE' }, apiError(404))).toBe('applied');
    expect(replayOutcome({ method: 'PUT' }, apiError(404))).toBe('rejected');
    expect(replayOutcome({ method: 'PATCH' }, apiError(422))).toBe('rejected');
  });

  it('keeps a write refused because another tab signed in as someone else (issue #289)', () => {
    expect(replayOutcome({ method: 'POST' }, apiError(409, 'ERR_ACCOUNT_MISMATCH'))).toBe('keep');
    expect(replayOutcome({ method: 'PUT' }, apiError(409, 'ERR_ACCOUNT_MISMATCH'))).toBe('keep');
  });
});

describe('offline queue conflicts (#465)', () => {
  const stale = apiError(412, 'ERR_SEALED_ROW_STALE');
  const req: QueuedRequest = { id: 'q1', url: '/criterion-sheets/s1', method: 'PATCH', body: { name: 'A', expected_updated_at: 't1' }, timestamp: 1, workspaceId: 'w' };

  async function settle(choice: SaveConflictChoice | null) {
    offlineQueue.set([]);
    const done = settleQueuedConflicts([{ req, err: stale }]);
    await vi.waitFor(() => expect(get(dialogQueue)[0]?.kind).toBe('saveConflict'));
    const [request] = get(dialogQueue);
    dialogQueue.set([]);
    if (request?.kind === 'saveConflict') request.settle(choice);
    await done;
    return get(offlineQueue);
  }

  it('hands a stale write to the teacher instead of dropping it', () => {
    expect(replayOutcome({ method: 'PATCH' }, stale)).toBe('conflict');
    expect(replayOutcome({ method: 'PUT' }, apiError(412, 'ERR_SCORES_CHANGED'))).toBe('rejected');
  });

  it('keep mine queues the write again without its precondition', async () => {
    expect(await settle('mine')).toEqual([{ ...req, body: { name: 'A' } }]);
  });

  it('take theirs leaves it dropped', async () => {
    expect(await settle('theirs')).toEqual([]);
  });

  it('deciding later puts it back unchanged', async () => {
    expect(await settle(null)).toEqual([req]);
  });
});
