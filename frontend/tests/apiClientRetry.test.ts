import { afterEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { api, ApiError } from '../src/lib/api/client';
import { httpErrorStore } from '../src/lib/stores/httpErrorStore';
import { sessionStore } from '../src/lib/stores/session';

describe('api client retry after a token refresh', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('reports a network failure of the retry as ERR_NETWORK, like the first attempt', async () => {
    // 401 -> refresh succeeds -> the retried request never gets a response.
    const mockFetch = vi.fn(async (url: RequestInfo | URL) => {
      const u = String(url);
      if (u.endsWith('/auth/refresh')) return new Response(null, { status: 200 });
      if (mockFetch.mock.calls.filter(([c]) => String(c) === u).length === 1) {
        return new Response(JSON.stringify({ detail: 'expired' }), { status: 401 });
      }
      throw new TypeError('Failed to fetch');
    });
    globalThis.fetch = mockFetch as typeof fetch;

    const err = await api.get('/exams', { silentError: true }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe('ERR_NETWORK');
    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it.each([
    [409, 'ERR_ACCOUNT_MISMATCH', 'reset'],
    [403, 'ERR_MFA_ENROLLMENT_REQUIRED', 'lock'],
  ] as const)('ends the tab session on a %i %s of the retry, like on the first attempt', async (status, code, action) => {
    const ended = vi.spyOn(sessionStore, action).mockImplementation(() => {});
    let requests = 0;
    globalThis.fetch = vi.fn(async (url: RequestInfo | URL) => {
      if (String(url).endsWith('/auth/refresh')) return new Response(null, { status: 200 });
      requests++;
      // A fresh refresh is only a retry away, so the first answer is the 401.
      return requests === 1
        ? new Response(JSON.stringify({ detail: 'expired' }), { status: 401 })
        : new Response(JSON.stringify({ detail: 'refused' }), { status, headers: { code } });
    }) as typeof fetch;

    const err = await api.get('/exams').catch((e: unknown) => e);
    expect((err as ApiError).code).toBe(code);
    expect(requests).toBe(2);
    expect(ended).toHaveBeenCalledOnce();
    expect(get(httpErrorStore).isOpen).toBe(false);
    ended.mockRestore();
  });
});

describe('api client timeout', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
  });

  it('rejects as ERR_NETWORK when the body stalls after the headers arrived', async () => {
    vi.useFakeTimers();
    // Headers arrive at once; the body never finishes unless the request's signal aborts it.
    globalThis.fetch = vi.fn(async (_url: RequestInfo | URL, init?: RequestInit) => {
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new TextEncoder().encode('{"partial":'));
          init?.signal?.addEventListener('abort', () => controller.error(new DOMException('aborted', 'AbortError')));
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
    }) as typeof fetch;

    const pending = api.get('/exams/stalled', { silentError: true }).catch((e: unknown) => e);
    await vi.advanceTimersByTimeAsync(30_000);
    const err = await pending;
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).code).toBe('ERR_NETWORK');
  });
});
