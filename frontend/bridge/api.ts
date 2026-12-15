/** The bridge's REST client: bearer agent token plus the bridge version header (`services/agent_tokens.py`); no cookies, no refresh. Errors carry the server's `code` header. */
import type { BridgeConfig } from './config';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
    /** The server's `detail` as sent, for callers that read structured errors. */
    readonly detail?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** What the agent should do about an error, in one sentence after the server's own detail. */
function advice(status: number, code: string | null): string {
  if (code === 'ERR_BRIDGE_INCOMPATIBLE') return 'Download the current connector in Examance → Settings → AI agents (MCP).';
  if (code === 'ERR_AGENT_SCOPE') return 'The token lacks this permission; the teacher can create a token with it in Settings.';
  if (status === 401) return 'The token is invalid, expired or revoked; the teacher needs a new one from Settings.';
  if (status === 429) return 'Too many requests; wait a minute.';
  return '';
}

/** One request (body included, so a large scan still fits) may take this long; a hung connection otherwise blocks the tool forever. */
const REQUEST_TIMEOUT_MS = 300_000;

type Query = Record<string, string | number | boolean | undefined | null>;

export class Api {
  private readonly base: string;
  /** Requests sent so far; the tool wrapper logs the difference per call. */
  requests = 0;

  constructor(
    private readonly config: BridgeConfig,
    private readonly timeoutMs = REQUEST_TIMEOUT_MS,
  ) {
    this.base = `${config.apiUrl}/api/v1`;
  }

  private url(path: string, query?: Query): string {
    // Paths carry tool arguments: only an absolute API path may pass, and the result must stay on the API origin.
    if (!path.startsWith('/') || path.startsWith('//') || path.split(/[/?#]/).some((part) => part === '..' || part === '.')) throw new Error(`Refused API path '${path}'.`);
    const url = new URL(this.base + path);
    if (url.origin !== new URL(this.base).origin) throw new Error(`Refused API path '${path}'.`);
    for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));
    return url.toString();
  }

  private async send(method: string, path: string, opts: { query?: Query; body?: unknown; headers?: Record<string, string> } = {}): Promise<Response> {
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.config.token}`,
      'X-Examance-Bridge': this.config.version,
      ...opts.headers,
    };
    if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
    let res: Response;
    this.requests++;
    try {
      res = await fetch(this.url(path, opts.query), { method, headers, body: opts.body === undefined ? undefined : JSON.stringify(opts.body), signal: AbortSignal.timeout(this.timeoutMs) });
    } catch (err: unknown) {
      if (err instanceof Error && err.name === 'TimeoutError') throw new ApiError(0, 'ERR_TIMEOUT', `The Examance API did not answer within ${Math.round(this.timeoutMs / 1000)} s; try again.`);
      throw new ApiError(0, 'ERR_NETWORK', `Cannot reach the Examance API at ${this.config.apiUrl}. Check EXAMANCE_URL / EXAMANCE_API_URL and the network.`);
    }
    if (res.ok) return res;
    const code = res.headers.get('code');
    let detail = `HTTP ${res.status}`;
    let raw: unknown;
    try {
      raw = ((await res.json()) as { detail?: unknown }).detail;
      if (typeof raw === 'string') detail = raw;
      else if (raw) detail = JSON.stringify(raw);
    } catch {
      // Not JSON: keep the status.
    }
    throw new ApiError(res.status, code, [detail, advice(res.status, code)].filter(Boolean).join(' '), raw);
  }

  async get<T>(path: string, query?: Query): Promise<T> {
    return (await (await this.send('GET', path, { query })).json()) as T;
  }

  async bytes(path: string, query?: Query): Promise<{ bytes: Uint8Array; status: number; type: string | null; headers: Headers }> {
    const res = await this.send('GET', path, { query });
    return { bytes: new Uint8Array(await res.arrayBuffer()), status: res.status, type: res.headers.get('content-type'), headers: res.headers };
  }

  async post<T>(path: string, body?: unknown): Promise<T> {
    const res = await this.send('POST', path, { body: body ?? {} });
    return (res.status === 204 ? undefined : await res.json()) as T;
  }

  async put<T>(path: string, body: unknown): Promise<T> {
    return (await (await this.send('PUT', path, { body })).json()) as T;
  }

  async patch<T>(path: string, body: unknown): Promise<T> {
    return (await (await this.send('PATCH', path, { body })).json()) as T;
  }

  async delete(path: string, headers?: Record<string, string>): Promise<void> {
    await this.send('DELETE', path, { headers });
  }
}
