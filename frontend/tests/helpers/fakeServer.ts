/**
 * In-memory backend for tests that need exams and exercises (always server-side, issue #47): `src/lib/demo/memoryApi.ts` behind a mock of
 * `lib/api/client`; unrouted calls answer 404. Install with
 *   vi.mock('../src/lib/api/client', async () => (await import('./helpers/fakeServer')).clientModule);
 */

import { createFakeApi, type FakeResponse } from '../../src/lib/demo/memoryApi';
import { texTreeRoute } from './fakeTexTree';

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

const fake = createFakeApi({ texTree: texTreeRoute });

export const fakeServer = {
  state: fake.state,
  /** Result writes taken from a hybrid account because the request announced them. */
  announced: [] as string[],
  /** The connection breaks right after the server took this many more announced writes. */
  cutAfter: Infinity,
  reset: () => {
    fake.reset();
    fakeServer.announced = [];
    fakeServer.cutAfter = Infinity;
  },
};

interface Opts {
  headers?: Record<string, string>;
}

/** The result writes the server's gate guards (`require_server_results_writable`; the list is pinned by backend/tests/test_results_home.py). */
const RESULT_WRITES = [
  /^POST \/exams\/[^/]+\/(students|submissions|pseudonyms\/rekey)$/,
  /^PATCH \/exams\/[^/]+\/submissions\/[^/]+\/score$/,
  /^PUT \/exams\/[^/]+\/submissions\/[^/]+\/(annotations|scores|grading-review)$/,
  /^PUT \/roster\/(students|enrolments)\/[^/]+$/,
  /^PUT \/gradebook\/(items|entries)\/[^/]+$/,
  /^PUT \/participation\/notes\/[^/]+$/,
];
const isResultWrite = (method: string, path: string, body: unknown) =>
  RESULT_WRITES.some((r) => r.test(`${method} ${path}`)) || (path.startsWith('/courses') && !!(body as { details?: unknown } | undefined)?.details);

/** Like the real server: a hybrid account's results stay out unless the request announces a move or an erasure. */
function answer(method: string, path: string, body?: unknown, opts?: Opts): FakeResponse {
  if (fake.state.storageMode === 'hybrid' && isResultWrite(method, path, body)) {
    if (!['move', 'erasure'].includes(opts?.headers?.['X-Results-Write'] ?? '')) throw new ApiError(503, 'ERR_RESULTS_IN_BROWSER', 'Results stay in the browser.');
    fakeServer.announced.push(`${method} ${path}`);
    if (--fakeServer.cutAfter === 0) {
      fake.handle(method, path, body);
      throw new ApiError(0, 'ERR_NETWORK', 'The connection broke.');
    }
  }
  const res = fake.handle(method, path, body);
  if (res.status >= 400) {
    const detail = (res.body as { detail?: string } | undefined)?.detail ?? `HTTP ${res.status}`;
    throw new ApiError(res.status, res.headers?.code ?? 'ERR_UNKNOWN', detail);
  }
  return res;
}

// Answered inside `then`, so a thrown ApiError becomes a rejection, as with the real async client.
function request(method: string, path: string, body?: unknown, opts?: Opts): Promise<any> {
  return Promise.resolve().then(() => answer(method, path, body, opts).body);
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
    post: (path: string, body?: unknown, opts?: Opts) => request('POST', path, body, opts),
    put: (path: string, body?: unknown, opts?: Opts) => request('PUT', path, body, opts),
    patch: (path: string, body?: unknown, opts?: Opts) => request('PATCH', path, body, opts),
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
