/** Starts the demo build (issue #608, docs/dev/demo.md) before the app: `fetch` answers `/api` from memory, and an invented teacher is signed in with a key only this tab knows. */
import { get } from 'svelte/store';
import { frontendVersion } from '#lib/stores/versionStore';
import { sessionStore } from '#lib/stores/session';
import { materializeSession } from '#lib/services/keyEnvelopeService';
import { createDemoApi, type DemoApi } from './demoApi';
import { FAKE_TEACHER_ID, type FakeResponse } from './memoryApi';
import type { Row } from './responses';
import { DEMO_TAB } from './tab';

/** Checked by scripts/build.mjs: in every demo build and in no other. */
export const DEMO_MARKER = 'examance-demo-memory-api';
const EMAIL = 'k.berger@gymnasium-example.de';
/** The TeX files of the browser engine, fetched at build time (scripts/fetch-demo-tex.mjs). */
const TEX_BASE = '/demo-tex';
/** Pages that only make sense with an account; the demo has no signed-out state. */
const ACCOUNT_PAGES = ['/unlock', '/register', '/forgot-password', '/reset-password', '/verify-email', '/delete-account', '/admin'];

function toResponse(answer: FakeResponse): Response {
  if (answer.status === 204) return new Response(null, { status: 204, headers: answer.headers });
  if (answer.bytes) return new Response(answer.bytes.slice().buffer, { status: answer.status, headers: answer.headers });
  // Serialised, so the app never holds the stored rows themselves.
  return new Response(JSON.stringify(answer.body ?? null), { status: answer.status, headers: { 'content-type': 'application/json', ...answer.headers } });
}

function parsedBody(text: string): Row {
  try {
    return JSON.parse(text) as Row;
  } catch {
    return {};
  }
}

/** The static host answers unknown paths with the app itself, which must not reach TeX as a file. */
async function texFile(real: typeof fetch, path: string): Promise<Response> {
  const res = await real(`${TEX_BASE}${path}`);
  const missing = !res.ok || (res.headers.get('content-type') ?? '').includes('text/html');
  return missing ? toResponse({ status: 404, body: { detail: 'Not in the demo.' }, headers: { code: 'ERR_NOT_FOUND' } }) : res;
}

/** A `fetch` that answers every `/api` request itself and never passes one on; anything else goes to *real*. */
export function demoFetch(api: DemoApi, real: typeof fetch): typeof fetch {
  return async (input, init) => {
    const request = new Request(input instanceof Request ? input : new URL(String(input), location.href), init);
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return real(input, init);
    if (url.pathname === '/api/health') return toResponse({ status: 200, body: { status: 'ok', version: frontendVersion } });
    const path = url.pathname.replace(/^\/api\/v1/, '');
    if (path.startsWith('/texlive/') || path.startsWith('/latex-assets/')) return texFile(real, path);
    const text = request.method === 'GET' ? '' : await request.text();
    return toResponse(await api.handle(request.method, `${path}${url.search}`, parsedBody(text), request.headers));
  };
}

/** A new tab would be a new demo without the visitor's changes, so the app's own links stay in this one. */
function keepLinksInTab(): void {
  document.addEventListener('click', (event) => {
    const link = (event.target as Element | null)?.closest?.('a[target="_blank"]');
    if (!(link instanceof HTMLAnchorElement) || link.origin !== location.origin || link.download) return;
    if (/\.\w+$/.test(link.pathname)) return;
    link.target = '';
  }, { capture: true });
}

/** Databases of demo tabs that are gone; a live tab holds the lock named like its database. */
async function dropLeftovers(): Promise<void> {
  if (!indexedDB.databases || !navigator.locks) return;
  void navigator.locks.request(`BlindGrade${DEMO_TAB}`, () => new Promise(() => {}));
  const held = new Set((await navigator.locks.query()).held?.map((lock) => lock.name));
  for (const { name } of await indexedDB.databases()) {
    if (name?.startsWith('BlindGrade-demo-') && name !== `BlindGrade${DEMO_TAB}` && !held.has(name)) indexedDB.deleteDatabase(name);
  }
}

export async function bootDemo(): Promise<void> {
  console.info(`[demo] ${DEMO_MARKER}: no backend, everything stays in this tab.`);
  // A duplicated tab brings a copy of the other one's session along.
  sessionStorage.clear();
  const { pathname } = location;
  if (ACCOUNT_PAGES.some((page) => pathname.startsWith(page))) history.replaceState(history.state, '', '/');
  globalThis.fetch = demoFetch(createDemoApi(), globalThis.fetch.bind(globalThis));
  keepLinksInTab();
  void dropLeftovers().catch(() => {});

  const vault = { dek: crypto.getRandomValues(new Uint8Array(32)), fallback: null, legacy: null, keyId: crypto.getRandomValues(new Uint8Array(16)) };
  const keys = await materializeSession(vault, EMAIL);
  if (!get(sessionStore).sessionKey) await sessionStore.unlock({ ...keys, email: EMAIL, teacherId: FAKE_TEACHER_ID, role: 'teacher', mode: 'authenticated' });
}
