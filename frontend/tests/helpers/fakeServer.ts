/**
 * In-memory backend for tests that need exams and exercises (always server-side, issue #47): `fakeApi.ts` behind a mock of
 * `lib/api/client`; unrouted calls answer 404. Install with
 *   vi.mock('../src/lib/api/client', async () => (await import('./helpers/fakeServer')).clientModule);
 */

import { createFakeApi, type FakeResponse } from './fakeApi';

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public retryAfterSeconds: number | null = null
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

const fake = createFakeApi();

export const fakeServer = {
  state: fake.state,
  reset: fake.reset,
};

function answer(method: string, path: string, body?: unknown): FakeResponse {
  const res = fake.handle(method, path, body);
  if (res.status >= 400) {
    const detail = (res.body as { detail?: string } | undefined)?.detail ?? `HTTP ${res.status}`;
    throw new ApiError(res.status, res.headers?.code ?? 'ERR_UNKNOWN', detail);
  }
  return res;
}

// Answered inside `then`, so a thrown ApiError becomes a rejection, as with the real async client.
function request(method: string, path: string, body?: unknown): Promise<any> {
  return Promise.resolve().then(() => answer(method, path, body).body);
}

function requestBinary(method: string, path: string, body?: unknown): Promise<ArrayBuffer> {
  return Promise.resolve().then(() => {
    const bytes = answer(method, path, body).bytes ?? new Uint8Array();
    return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  });
}

/** Drop-in replacement for `src/lib/api/client`'s exports. */
export const clientModule = {
  ApiError,
  api: {
    get: (path: string) => request('GET', path),
    post: (path: string, body?: unknown) => request('POST', path, body),
    put: (path: string, body?: unknown) => request('PUT', path, body),
    patch: (path: string, body?: unknown) => request('PATCH', path, body),
    delete: (path: string) => request('DELETE', path),
    getBinary: (path: string) => requestBinary('GET', path),
    getBinaryWithHeaders: (path: string, names: string[]) =>
      Promise.resolve().then(() => {
        const res = answer('GET', path);
        const bytes = res.bytes ?? new Uint8Array();
        return { bytes: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, headers: Object.fromEntries(names.map((n) => [n, res.headers?.[n] ?? null])) };
      }),
  },
};
