import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/lib/api/client';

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
