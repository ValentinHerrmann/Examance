import { afterEach, describe, expect, it, vi } from 'vitest';
import { api, ApiError } from '../src/lib/api/client';

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

describe('identical concurrent GETs share one request', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('sends one fetch for two concurrent identical GETs and gives each caller its own copy', async () => {
    const mockFetch = vi.fn(async () => json({ items: [1, 2] }));
    globalThis.fetch = mockFetch as typeof fetch;

    const [a, b] = await Promise.all([
      api.get<{ items: number[] }>('/exams', { silentError: true }),
      api.get<{ items: number[] }>('/exams', { silentError: true }),
    ]);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(a).toEqual({ items: [1, 2] });
    expect(b).toEqual({ items: [1, 2] });
    a.items.push(3);
    expect(b.items).toEqual([1, 2]);
  });

  it('fetches again once the earlier request has settled', async () => {
    const mockFetch = vi.fn(async () => json([]));
    globalThis.fetch = mockFetch as typeof fetch;

    await api.get('/exams', { silentError: true });
    await api.get('/exams', { silentError: true });

    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('keeps GETs with different paths or options apart', async () => {
    const mockFetch = vi.fn(async () => json([]));
    globalThis.fetch = mockFetch as typeof fetch;

    await Promise.all([
      api.get('/exams', { silentError: true }),
      api.get('/exams/summaries', { silentError: true }),
      api.get('/exams'),
    ]);

    expect(mockFetch).toHaveBeenCalledTimes(3);
  });

  it('never merges POSTs', async () => {
    const mockFetch = vi.fn(async () => json({ ok: true }));
    globalThis.fetch = mockFetch as typeof fetch;

    await Promise.all([
      api.post('/exams', { title: 'a' }, { silentError: true }),
      api.post('/exams', { title: 'a' }, { silentError: true }),
    ]);

    expect(mockFetch).toHaveBeenCalledTimes(2);
  });

  it('hands an error to every caller that joined', async () => {
    const mockFetch = vi.fn(async () => json({ detail: 'gone' }, 404));
    globalThis.fetch = mockFetch as typeof fetch;

    const results = await Promise.allSettled([
      api.get('/exams/x', { silentError: true }),
      api.get('/exams/x', { silentError: true }),
    ]);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    for (const r of results) {
      expect(r.status).toBe('rejected');
      expect((r as PromiseRejectedResult).reason).toBeInstanceOf(ApiError);
      expect(((r as PromiseRejectedResult).reason as ApiError).status).toBe(404);
    }
  });

  it('shares binary GETs too, with a separate buffer per caller', async () => {
    const mockFetch = vi.fn(async () => new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    globalThis.fetch = mockFetch as typeof fetch;

    const [a, b] = await Promise.all([
      api.getBinary('/scans/1', { silentError: true }),
      api.getBinary('/scans/1', { silentError: true }),
    ]);

    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(a).not.toBe(b);
    expect([...new Uint8Array(b)]).toEqual([1, 2, 3]);
  });
});
