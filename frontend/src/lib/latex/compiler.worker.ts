/// <reference lib="webworker" />
/**
 * The browser LaTeX engine (issue #346): the browser shell around the host-neutral core `engine/host.ts`.
 * Protocol (compiler.ts): {type:'device', lowMemory} first, {type:'assets'}, {type:'preload'}, {id, latexSource, resources, seedAux, session?}; answers {id, status},
 * {type:'download', …}, {id, success, pdfBytes, missingGraphics, aux} or {id, success:false, error, log, engineFailed?, unavailable?}; with `drawn` first
 * {id, type:'page', page, drawable, bitmap, width, height} per typeset page and {id, type:'pages-done', count} (drawn pages, issue #352); and asks
 * {type:'tree-request', reqId, kind, path?} for TeX Live files, which the main thread fetches through the authenticated API client.
 */
import { errorText } from "#lib/utils/errorText";
import { DEFAULT_MEMORY_BUDGET, EngineUnavailableError } from './engine/engine';
import { idb, type TreeManifest, type TreeSource } from './engine/tree';
import { createEngineHost, inflateAndVerify, parseEngineSums, type CompileRequest, type FormatCache } from './engine/host';
import type { CanvasHost } from './engine/xdvRender/renderer';
import type { DrawContext } from './engine/xdvRender/content';
import engineSums from '../../../static/core/latex-engine/SHA256SUMS?raw';

const ENGINE_BASE = '/core/latex-engine';
/** Set by the main thread's first message (`lowMemoryDevice`: workers cannot tell an iPad from a Mac): low-memory devices keep one live session and a lower budget, and draw no pages (the outline instance needs memory of its own); elsewhere the exercise editor's task sheet and solution each keep theirs. */
let lowMemory = false;

// --- TeX Live files through the main thread ------------------------------------------------

let treeReq = 0;
const treeWaiters = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();

function askMain<T>(msg: { kind: 'manifest' } | { kind: 'file'; path: string; version: string }): Promise<T> {
  const reqId = ++treeReq;
  return new Promise<T>((resolve, reject) => {
    treeWaiters.set(reqId, { resolve: resolve as (v: unknown) => void, reject });
    self.postMessage({ type: 'tree-request', reqId, ...msg });
  });
}

const source: TreeSource = {
  manifest: () => askMain<TreeManifest>({ kind: 'manifest' }),
  file: (path, version) => askMain<Uint8Array>({ kind: 'file', path, version }),
};

// --- engine files ---------------------------------------------------------------------------

/** The committed checksums of the uncompressed engine files (written by build-engine.sh). */
const ENGINE_SUMS = parseEngineSums(engineSums);

/** A gzipped engine file committed under static/, inflated and checked against the checksum bundled with this build. */
async function fetchGz(name: string, onBytes: (n: number) => void): Promise<Uint8Array<ArrayBuffer>> {
  const res = await fetch(`${ENGINE_BASE}/${name}.gz`);
  if (!res.ok) throw new Error(`LaTeX engine file ${name}: HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  onBytes(bytes.length);
  return inflateAndVerify(name, bytes, ENGINE_SUMS);
}

// --- formats per preamble in IndexedDB (issue #344) -----------------------------------------

const FORMAT_DB = 'examance-latex-formats';
const MAX_FORMATS = 8;

async function formatDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return null;
  return new Promise((resolve) => {
    const req = indexedDB.open(FORMAT_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore('formats');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
}

/** Formats hold no workspace data (template and package code only), so they live outside the encrypted vault; least recently used go first. */
const formatCache: FormatCache = {
  async store(key, bytes) {
    const db = await formatDb();
    if (!db) return;
    try {
      const store = db.transaction('formats', 'readwrite').objectStore('formats');
      store.put({ bytes, used: Date.now() }, key);
      const keys = (await idb(store.getAllKeys())) as string[];
      if (keys.length > MAX_FORMATS) {
        const all = (await idb(db.transaction('formats').objectStore('formats').getAll())) as { used: number }[];
        const order = keys.map((k, i) => [k, all[i].used] as const).sort((a, b) => a[1] - b[1]);
        const tx = db.transaction('formats', 'readwrite');
        for (const [k] of order.slice(0, keys.length - MAX_FORMATS)) tx.objectStore('formats').delete(k);
      }
    } finally {
      db.close();
    }
  },
  async load(key) {
    const db = await formatDb();
    if (!db) return null;
    try {
      const hit = (await idb(db.transaction('formats').objectStore('formats').get(key))) as { bytes: Uint8Array } | undefined;
      if (hit) db.transaction('formats', 'readwrite').objectStore('formats').put({ bytes: hit.bytes, used: Date.now() }, key);
      return hit?.bytes ?? null;
    } finally {
      db.close();
    }
  },
};

// --- drawn pages ----------------------------------------------------------------------------

const offscreen: CanvasHost<ImageBitmap> = {
  create(width, height) {
    const canvas = new OffscreenCanvas(width, height);
    return { ctx: canvas.getContext('2d') as unknown as DrawContext, finish: () => canvas.transferToImageBitmap() };
  },
  path: () => new Path2D(),
};

// --- host and messages ----------------------------------------------------------------------

let engineHost: ReturnType<typeof createEngineHost<ImageBitmap>> | null = null;

/** Created on first use, after the `device` message set `lowMemory`. */
function host() {
  engineHost ??= createEngineHost<ImageBitmap>({
    source,
    loadEngineFile: fetchGz,
    formatCache,
    engineBuild: ENGINE_SUMS.get('xetex.wasm') ?? '',
    memoryBudget: lowMemory ? 500 * 2 ** 20 : DEFAULT_MEMORY_BUDGET,
    maxSessions: lowMemory ? 1 : 2,
    canvas: lowMemory ? null : offscreen,
    onDownload: (event) => self.postMessage({ type: 'download', ...event }),
  });
  return engineHost;
}

async function compile(req: CompileRequest): Promise<void> {
  const answer = await host().compile(req, {
    compiling: () => self.postMessage({ id: req.id, status: 'compiling' }),
    page: ({ page, drawable, bitmap, width, height }) =>
      self.postMessage({ id: req.id, type: 'page', page, drawable, bitmap, width, height }, bitmap ? [bitmap] : []),
    pagesDone: (count) => self.postMessage({ id: req.id, type: 'pages-done', count }),
  });
  if (!answer.success) {
    self.postMessage({ id: req.id, ...answer });
    return;
  }
  const { pdfBytes, synctex, provenance } = answer;
  const transfer = [pdfBytes.buffer, ...(synctex ? [synctex.buffer] : []), ...(provenance ? [provenance.buffer] : [])];
  self.postMessage({ id: req.id, ...answer }, transfer);
}

let queue: Promise<void> = Promise.resolve();

/** Runs `step` after the queued work; a failure is logged, never left in the chain, or every later compile would wait for the main thread's timeout (#470). */
function enqueue(step: () => Promise<void>): void {
  queue = queue.then(step).catch((err) => console.warn('[CompilerWorker] Queued step failed.', err));
}

async function preload(): Promise<void> {
  try {
    await host().boot();
  } catch (err) {
    console.warn('[CompilerWorker] Preload failed; the first compile will retry.', err);
  }
}

self.onmessage = (e: MessageEvent) => {
  const data = e.data;
  if (data?.type === 'tree-reply') {
    const w = treeWaiters.get(data.reqId);
    treeWaiters.delete(data.reqId);
    if (data.error) w?.reject(new Error(data.error));
    else w?.resolve(data.value);
    return;
  }
  if (data?.type === 'device') {
    lowMemory = data.lowMemory === true;
    return;
  }
  if (data?.type === 'assets') {
    enqueue(() => host().setAssets(data.files));
    return;
  }
  if (data?.type === 'preload') {
    // A failed boot only costs the head start; the first compile retries it.
    enqueue(preload);
    return;
  }
  if (!data || typeof data !== 'object') return;
  const req = data as CompileRequest;
  enqueue(async () => {
    try {
      await compile(req);
    } catch (err) {
      // The engine is in an unknown state: drop the session, so the next compile starts clean (the old resetRunner rule).
      if (req.session) host().dropSession(req.session);
      const message = errorText(err);
      // A throw is the engine failing (boot, download, crash), never the document: the main thread may compile it on the server instead.
      self.postMessage({ id: req.id, success: false, error: message, engineFailed: true, unavailable: err instanceof EngineUnavailableError });
    }
  });
};
