import { describe, expect, it } from 'vitest';
import { isTransientError, replayOutcome } from '../src/lib/services/offlineQueue';

const apiError = (status: number, code = 'ERR_UNKNOWN') => Object.assign(new Error(code), { status, code });

describe('offline queue error classes', () => {
  it('queues only failures a replay can fix', () => {
    expect(isTransientError(apiError(0, 'ERR_NETWORK'))).toBe(true);
    expect(isTransientError(apiError(503))).toBe(true);
    expect(isTransientError(apiError(503, 'ERR_RESULTS_IN_BROWSER'))).toBe(true);
    expect(isTransientError(apiError(429))).toBe(true);
    expect(isTransientError(apiError(400))).toBe(false);
    expect(isTransientError(apiError(409))).toBe(false);
    expect(isTransientError(new TypeError('bug'))).toBe(false);
  });

  it('keeps entries on auth and server trouble, drops what landed or was refused', () => {
    expect(replayOutcome({ method: 'PUT' }, apiError(502))).toBe('keep');
    expect(replayOutcome({ method: 'PUT' }, apiError(503, 'ERR_RESULTS_IN_BROWSER'))).toBe('held');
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
  it('hands a stale write to the teacher instead of dropping it', () => {
    expect(replayOutcome({ method: 'PATCH' }, apiError(412, 'ERR_SEALED_ROW_STALE'))).toBe('conflict');
    expect(replayOutcome({ method: 'PUT' }, apiError(412, 'ERR_SCORES_CHANGED'))).toBe('rejected');
  });
});
