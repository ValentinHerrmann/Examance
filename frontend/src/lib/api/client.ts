/** Typed API fetch wrapper. SECURITY: `credentials: 'include'` on every request (httpOnly cookies); the access token is never read or stored in JS. 401 -> silent refresh via POST /api/v1/auth/refresh; refresh failure -> redirect to /unlock. */

import { get } from 'svelte/store';
import { sessionStore } from '#lib/stores/session';
import { translate, translateOptional } from '#lib/i18n';
import { apiUrl } from '#lib/api/origin';
import { tellUser } from '#lib/stores/appDialogs';
import { httpErrorStore } from '#lib/stores/httpErrorStore';
import { loginLockout } from '#lib/stores/loginLockout';
import { noteMaintenanceRevision, refreshMaintenance } from '#lib/stores/maintenanceStore';
import { noteAccessExpiryFrom } from '#lib/api/accessExpiry';

// Every fetch() is bounded: a stalled connection would otherwise never resolve or reject, leaving isLoading stuck with no error. Binary requests (scans, PDFs) get a longer bound; compiles are background jobs polled with short requests.
const DEFAULT_TIMEOUT_MS = 25_000;
const BINARY_TIMEOUT_MS = 150_000;

function withTimeoutSignal(timeoutMs: number): { signal: AbortSignal; cancel: () => void } {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return { signal: controller.signal, cancel: () => clearTimeout(timer) };
}

/** The API origin comes only from `apiOrigin()` (issue #198): `api.<this host>`, PUBLIC_API_URL, or this origin through Vite's proxy in dev. */
function getBaseUrl(): string {
  return apiUrl('/api/v1');
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    /** Seconds until retry, from `Retry-After`. Only set on a 429 (login cooloff lasts one minute to an hour). */
    public retryAfterSeconds: number | null = null,
    /** The parsed JSON error body, for endpoints that send more than `detail` (compile log). */
    public body: Record<string, unknown> | null = null
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** The server's message for an API error, else the given fallback text. */
export function apiErrorMessage(err: unknown, fallback: string): string {
  return err instanceof ApiError ? err.message : fallback;
}

/** `Retry-After` in seconds, or null when absent or not a plain count. */
function parseRetryAfter(response: Response): number | null {
  const raw = response.headers.get('Retry-After');
  if (!raw) {
    return null;
  }
  const seconds = Number(raw);
  return Number.isFinite(seconds) && seconds > 0 ? seconds : null;
}

async function parseError(response: Response): Promise<ApiError> {
  try {
    const body = await response.json();
    let detailStr = translate('errors.unknown');
    if (typeof body.detail === 'string') {
      detailStr = body.detail;
    } else if (body.detail !== undefined && body.detail !== null) {
      detailStr = JSON.stringify(body.detail);
    } else if (body.message) {
      detailStr = String(body.message);
    }
    // The backend attaches the code as a response *header*, not in the body (see the HTTPException(headers={'code': ...}) calls across the routers). The body is checked first so a future JSON-carried code still wins.
    const code = body.code ?? response.headers.get('code') ?? 'ERR_UNKNOWN';
    // The backend ships an English `detail` next to a machine-readable `code`. Prefer a localized message for known codes and keep the server text as the fallback so unmapped errors stay diagnosable.
    return new ApiError(
      response.status,
      code,
      translateOptional(`errors.code.${code}`) ?? detailStr,
      parseRetryAfter(response),
      body && typeof body === 'object' ? body : null,
    );
  } catch {
    // No JSON body (or unparseable) — the header may still carry the code.
    const headerCode = response.headers.get('code') ?? 'ERR_UNKNOWN';
    return new ApiError(
      response.status,
      headerCode,
      translateOptional(`errors.code.${headerCode}`) ?? response.statusText,
      parseRetryAfter(response),
    );
  }
}

/** The parts of `/auth/refresh`'s answer the client reads; `status` is `ok` only for a full session. */
export interface RefreshAnswer {
  id: string;
  email: string;
  role: 'teacher' | 'admin';
  status: 'ok' | 'factor_required' | 'enroll_required' | 'approval_pending';
}

let refreshPromise: Promise<RefreshAnswer | null> | null = null;
let lastRefreshAt = 0;

/** A 401 this soon after a successful refresh means the request raced the rotation, so retry it rather than refresh again: POST /auth/refresh treats a second use of a revoked refresh token as theft and revokes the whole family (logs the user out). */
const REFRESH_GRACE_MS = 5000;

/** A frozen or suspended tab (a phone app put away mid-refresh) can hold the refresh lock for good; past this wait the refresh fails as a network error instead of hanging. */
export const REFRESH_LOCK_WAIT_MS = 10_000;

/** Runs the rotation under the cross-tab lock, waiting at most `REFRESH_LOCK_WAIT_MS` for it. */
async function refreshUnderLock(locks: LockManager): Promise<RefreshAnswer | null> {
  try {
    return await locks.request('examance-auth-refresh', { signal: AbortSignal.timeout(REFRESH_LOCK_WAIT_MS) }, () => refreshToken());
  } catch (err) {
    // Only the lock wait throws a DOMException (TimeoutError); refreshToken reports ApiErrors.
    if (err instanceof DOMException) throw new ApiError(0, 'ERR_NETWORK', translate('errors.network'));
    throw err;
  }
}

/** Rotate the refresh cookie once for every concurrent caller in this tab. Tabs share the cookie, so the rotation runs under a cross-tab lock: a waiting tab then sends the new token, not the revoked one. */
export function refreshSession(): Promise<RefreshAnswer | null> {
  if (!refreshPromise) {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    const run = locks ? refreshUnderLock(locks) : refreshToken();
    refreshPromise = run.finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

/** Null when the body cannot be read; the rotation itself still succeeded. */
async function refreshToken(): Promise<RefreshAnswer | null> {
  const { signal, cancel } = withTimeoutSignal(DEFAULT_TIMEOUT_MS);
  try {
    const resp = await fetch(`${getBaseUrl()}/auth/refresh`, {
      method: 'POST',
      credentials: 'include',
      signal,
    });
    if (!resp.ok) {
      const err = await parseError(resp);
      throw err;
    }
    lastRefreshAt = Date.now();
    // The new access token's expiry decides when the next reload refreshes (issue #414); an unreadable body only means the next one refreshes early.
    const body: unknown = await resp.json().catch(() => null);
    noteAccessExpiryFrom(body);
    return body && typeof body === 'object' && 'status' in body ? (body as RefreshAnswer) : null;
  } catch (err: unknown) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(0, 'ERR_NETWORK', (err as { message?: string } | null)?.message || translate('errors.network'));
  } finally {
    cancel();
  }
}

let demoNoticeOpen = false;

function noteDemoUnavailable(): void {
  if (demoNoticeOpen) return;
  demoNoticeOpen = true;
  void tellUser(translate('demo.unavailable.body'), { title: translate('demo.unavailable.title') }).finally(() => (demoNoticeOpen = false));
}

async function handleNonOkResponse(resp: Response, silentError?: boolean): Promise<never> {
  const err = await parseError(resp);
  if (err.status === 429 && err.retryAfterSeconds !== null) {
    // Keyed on status, not ERR_ACCOUNT_LOCKED, so the IP-based limiter (429 with Retry-After but no `code` header, surfacing as ERR_UNKNOWN) is covered too. Set even for silent callers: this is page state, not a dialog.
    loginLockout.start(err.retryAfterSeconds);
  }
  if (err.code === 'ERR_MAINTENANCE' || err.code === 'ERR_MAINTENANCE_LOGIN_BLOCKED') {
    // Announced maintenance (issue #130): the maintenance notice explains it, not the error modal.
    void refreshMaintenance();
    throw err;
  }
  // Account changes paused by maintenance: the form shows why; the notice catches up too.
  if (err.code === 'ERR_MAINTENANCE_ACCOUNT_PAUSED') void refreshMaintenance();
  if (err.code === 'ERR_DEMO_UNAVAILABLE') {
    // The demo has no server for this (issue #608): a plain notice, not an error, and not once per request of a batch.
    noteDemoUnavailable();
    throw err;
  }
  if (!silentError) {
    httpErrorStore.showError(err.status, err.message, err.code);
  }
  throw err;
}

/** A factor was accepted, so the server cleared the cooloff; drop ours. Scoped to auth paths: an unrelated success (e.g. a health poll) says nothing about the account's lock state. */
function noteAuthSuccess(path: string): void {
  // Registration and account deletion prove nothing about signing in, so they must not lift a lockout.
  if (path.startsWith('/auth/') && !path.startsWith('/auth/register') && !path.startsWith('/auth/account-deletion')) {
    loginLockout.clear();
  }
}

/** JSON by default; binary and multipart bodies keep their own content type. */
function encodeBody(body: unknown, headers: Record<string, string>): BodyInit | undefined {
  if (body === undefined) return undefined;
  if (body instanceof Uint8Array || body instanceof ArrayBuffer) {
    headers['Content-Type'] = 'application/octet-stream';
    return body as BodyInit;
  }
  // The browser sets the multipart boundary itself.
  if (body instanceof FormData) return body;
  headers['Content-Type'] = 'application/json';
  return JSON.stringify(body);
}

/** A request that got no usable response (unreachable, blocked by CORS, or timed out). */
function networkError(silentError: boolean | undefined): ApiError {
  const netErr = new ApiError(
    0,
    'ERR_NETWORK',
    'No response from the server. It may be unreachable, or it rejected the request before answering.'
  );
  if (!silentError) {
    httpErrorStore.showError(netErr.status, netErr.message, netErr.code);
  }
  return netErr;
}

/** A response whose timer still runs: the caller cancels it once the body is read, so a stalled body times out too. */
interface SentRequest {
  response: Response;
  signal: AbortSignal;
  cancel: () => void;
}

/** One fetch attempt, used for the first try and the retry after a refresh alike, so both fail as ERR_NETWORK. */
async function sendOnce(
  method: string,
  path: string,
  headers: Record<string, string>,
  bodyInit: BodyInit | undefined,
  timeoutMs: number,
  silentError: boolean | undefined
): Promise<SentRequest> {
  const { signal, cancel } = withTimeoutSignal(timeoutMs);
  try {
    const response = await fetch(`${getBaseUrl()}${path}`, {
      method,
      headers,
      body: bodyInit,
      credentials: 'include', // Always include httpOnly cookies
      signal,
    });
    noteMaintenanceRevision(response.headers.get('maintenance-revision'));
    return { response, signal, cancel };
  } catch {
    // fetch rejects when no usable response arrived: server unreachable, a response without the CORS headers, or a timeout (AbortError, indistinguishable from a never-resolving stall).
    cancel();
    throw networkError(silentError);
  }
}

/** The account no longer satisfies the two-factor policy (e.g. an admin reset its factors): lock and send the teacher to /unlock to enroll. Skipped on /unlock itself, where enrollment runs: locking mid-flow would wipe sessionStorage and broadcast SESSION_LOCKED. */
async function handleMfaEnrollmentRequired(resp: Response): Promise<never> {
  const onUnlockPage =
    typeof window !== 'undefined' && window.location.pathname.startsWith('/unlock');
  if (!onUnlockPage) {
    sessionStore.lock();
    if (typeof window !== 'undefined') {
      window.location.assign('/unlock');
    }
  }
  return handleNonOkResponse(resp, true);
}

/** Another tab signed in as someone else. Drop only this tab's keys (no broadcast: the other tab owns the cookie now) and never write into that account. */
async function handleAccountMismatch(resp: Response): Promise<never> {
  sessionStore.reset();
  if (typeof window !== 'undefined' && !window.location.pathname.startsWith('/unlock')) {
    window.location.assign('/unlock');
  }
  return handleNonOkResponse(resp, true);
}

/** Answers that end this tab's session instead of only failing the request; checked on the first answer and on the retry after a refresh alike. */
async function handleErrorResponse(resp: Response, silentError?: boolean): Promise<never> {
  const code = resp.headers.get('code');
  if (resp.status === 403 && code === 'ERR_MFA_ENROLLMENT_REQUIRED') return handleMfaEnrollmentRequired(resp);
  if (resp.status === 409 && code === 'ERR_ACCOUNT_MISMATCH') return handleAccountMismatch(resp);
  return handleNonOkResponse(resp, silentError);
}

/** Waits for the (deduplicated) session refresh after a 401; a failed refresh surfaces as the request's error. */
async function awaitSessionRefresh(silentError: boolean | undefined): Promise<void> {
  // Deduplicate concurrent refreshes. A request that 401'd by racing a just-finished refresh retries directly; a second rotation would trip token-theft detection and revoke every session.
  if (!refreshPromise && Date.now() - lastRefreshAt >= REFRESH_GRACE_MS) {
    void refreshSession().catch(() => {});
  }
  try {
    if (refreshPromise) await refreshPromise;
  } catch (err: unknown) {
    if (!silentError) {
      const status = err instanceof ApiError && err.status ? err.status : 401;
      const { message, code } = (err ?? {}) as { message?: string; code?: string };
      httpErrorStore.showError(status, message || translate('errors.unauthorized'), code || 'ERR_UNAUTHORIZED');
    }
    throw err;
  }
}

type RequestFlags = { binary?: boolean; longTimeout?: boolean; silentError?: boolean; pendingOn202?: boolean; headers?: Record<string, string>; responseHeaders?: string[] };

/** GETs still waiting for their answer, by everything that shapes the request and its handling; an entry leaves when it settles, so nothing is cached. */
const inflightGets = new Map<string, { promise: Promise<unknown>; joiners: number }>();

/** Identical concurrent GETs share one fetch. Once anyone joined, every caller gets its own copy, so one caller's mutation never reaches another. */
function dedupedGet<T>(key: string, run: () => Promise<T>): Promise<T> {
  const pending = inflightGets.get(key);
  if (pending) {
    pending.joiners++;
    return pending.promise.then((value) => structuredClone(value) as T);
  }
  const entry = { promise: run().finally(() => inflightGets.delete(key)), joiners: 0 };
  inflightGets.set(key, entry);
  return entry.promise.then((value) => (entry.joiners > 0 ? structuredClone(value) : value)) as Promise<T>;
}

async function request<T>(method: string, path: string, body?: unknown, options: RequestFlags = {}): Promise<T> {
  const headers: Record<string, string> = { ...options.headers };
  // The server answers 409 ERR_ACCOUNT_MISMATCH when the cookie now belongs to another account (S12).
  const account = get(sessionStore).teacherId;
  if (account) headers['X-Expected-Account'] = account;
  if (method !== 'GET') return send<T>(method, path, body, headers, options);
  const { binary, longTimeout, silentError, pendingOn202 } = options;
  const key = JSON.stringify([path, headers, !!binary, !!longTimeout, !!silentError, !!pendingOn202, options.responseHeaders ?? null]);
  return dedupedGet(key, () => send<T>(method, path, body, headers, options));
}

async function send<T>(
  method: string,
  path: string,
  body: unknown,
  headers: Record<string, string>,
  options: RequestFlags
): Promise<T> {
  const bodyInit = encodeBody(body, headers);

  const timeoutMs = options.binary || options.longTimeout ? BINARY_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
  const attempt = () => sendOnce(method, path, headers, bodyInit, timeoutMs, options.silentError);

  // 202 with `pendingOn202` means "not ready yet" (compile job polls): undefined, like a 204.
  const parseBody = async (r: Response): Promise<T> => {
    if (r.status === 204 || (r.status === 202 && options.pendingOn202)) return undefined as T;
    if (options.binary) {
      const bytes = await r.arrayBuffer();
      const names = options.responseHeaders;
      return (names ? { bytes, headers: Object.fromEntries(names.map((n) => [n, r.headers.get(n)])) } : bytes) as T;
    }
    const data = await r.json();
    // Sign-in steps and the password change report when the new access token expires (issue #414).
    if (path.startsWith('/auth/') || path.startsWith('/webauthn/login')) noteAccessExpiryFrom(data);
    return data as T;
  };

  // Reads the answer under the request's own timer, which ends only here.
  const finish = async (sent: SentRequest): Promise<T> => {
    try {
      if (!sent.response.ok) {
        await handleErrorResponse(sent.response, options.silentError);
      }
      noteAuthSuccess(path);
      return await parseBody(sent.response);
    } catch (err) {
      if (sent.signal.aborted && !(err instanceof ApiError)) throw networkError(options.silentError);
      throw err;
    } finally {
      sent.cancel();
    }
  };

  const first = await attempt();
  if (first.response.status === 401 && !path.startsWith('/auth/')) {
    first.cancel();
    await awaitSessionRefresh(options.silentError);
    // Retry original request after refresh
    return finish(await attempt());
  }

  return finish(first);
}

/** Per-call options; `headers` carries e.g. the trash group of one UI action (`X-Trash-Group`). */
export interface RequestOptions {
  silentError?: boolean;
  /** The binary timeout for a JSON answer that carries a large payload (a student's sealed result on mobile data). */
  longTimeout?: boolean;
  headers?: Record<string, string>;
}

export const api = {
  get: <T>(path: string, options?: RequestOptions) => request<T>('GET', path, undefined, options),
  post: <T>(path: string, body?: unknown, options?: RequestOptions) => request<T>('POST', path, body, options),
  patch: <T>(path: string, body: unknown, options?: RequestOptions) => request<T>('PATCH', path, body, options),
  put: <T>(path: string, body: unknown, options?: RequestOptions) => request<T>('PUT', path, body, options),
  delete: <T>(path: string, options?: RequestOptions) => request<T>('DELETE', path, undefined, options),
  /** Multipart upload with a JSON answer, on the long timeout. */
  postForm: <T>(path: string, form: FormData, options?: RequestOptions) =>
    request<T>('POST', path, form, { ...options, longTimeout: true }),
  postBinary: (path: string, data: Uint8Array) =>
    request<ArrayBuffer>('POST', path, data, { binary: true }),
  getBinary: (path: string, options?: { silentError?: boolean }) =>
    request<ArrayBuffer>('GET', path, undefined, { ...options, binary: true }),
  /** Binary GET plus the named response headers (null when absent), e.g. the scan's `X-Scan-Iv` (issue #414). */
  getBinaryWithHeaders: (path: string, names: string[], options?: { silentError?: boolean }) =>
    request<{ bytes: ArrayBuffer; headers: Record<string, string | null> }>('GET', path, undefined, { ...options, binary: true, responseHeaders: names }),
  /** Binary GET that answers undefined while the server says 202 (still running). */
  pollBinary: (path: string, options?: { silentError?: boolean }) =>
    request<ArrayBuffer | undefined>('GET', path, undefined, { ...options, binary: true, pendingOn202: true }),
};
