import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, REFRESH_LOCK_WAIT_MS, refreshSession } from '#lib/api/client';

// Regression: a phone app reopened while a frozen instance held the refresh lock left /unlock spinning forever.
describe('refreshSession under a held cross-tab lock', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('gives up after the lock wait and fails like a network error', async () => {
    vi.useFakeTimers();
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    // A lock that is never granted: only the abort signal ends the wait.
    const request = (_name: string, opts: { signal: AbortSignal }) =>
      new Promise((_, reject) => opts.signal.addEventListener('abort', () => reject(opts.signal.reason)));
    vi.stubGlobal('navigator', { locks: { request } });
    vi.spyOn(AbortSignal, 'timeout').mockImplementation((ms: number) => {
      const controller = new AbortController();
      setTimeout(() => controller.abort(new DOMException('timed out', 'TimeoutError')), ms);
      return controller.signal;
    });

    const pending = refreshSession();
    const settled = expect(pending).rejects.toBeInstanceOf(ApiError);
    await vi.advanceTimersByTimeAsync(REFRESH_LOCK_WAIT_MS);
    await settled;
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
