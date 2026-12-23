/** Where the offline queue rests (docs/dev/offline_queue.md): `db.offlineQueue`, or `db.sealedQueue` with the body sealed under the data key and everything the replay order needs beside it; `queueTarget.ts` says which one takes new entries. Only `offlineQueue.ts` uses it, one call at a time. */
import { openJson, sealJson, aadFor, type FallbackKeys } from '#lib/crypto/recordCodec';
import { db } from '#lib/db/db';
import type { QueuedRequest, SealedQueueRow } from '#lib/db/schema';
import { STORES_SEALED } from '#lib/services/queueTarget';
import { bytesEqual } from '#lib/utils/bytes';
import { safeLocalStorage } from '#lib/utils/storage';

/** Entries under this key move into the table that takes new ones. */
const LEGACY_QUEUE_KEY = 'bg_offline_queue';

interface Stored {
  /** The object in memory that matches the stored row: identity tells changed entries apart. */
  req: QueuedRequest;
  source: 'sealed' | 'plain' | 'legacy';
  ct?: Uint8Array;
  iv?: Uint8Array;
}

/** What this tab last read or wrote. */
let known = new Map<string, Stored>();

export interface StoreContext {
  /** Only ever encrypts, so an entry made right before a lock is still stored sealed. */
  sealKey: CryptoKey | null;
  workspaceId: string | null;
  /** The session proved that it owns the workspace: only then are entries from another place sealed under its key. */
  ownerConfirmed: boolean;
}

const hasIdb = () => typeof indexedDB !== 'undefined' && Boolean(db.sealedQueue);
const aadOf = (id: string) => aadFor('queue', id);

/** The row a POST creates: its id, or a student's pseudonym; readable while the body is closed. */
export function createdRow(req: QueuedRequest): string | undefined {
  const { id, pseudonym_hmac: pseudonym } = (req.body ?? {}) as { id?: unknown; pseudonym_hmac?: unknown };
  const row = id ?? pseudonym;
  return typeof row === 'string' ? row : req.rowId;
}

function readLegacy(): QueuedRequest[] {
  try {
    const list: unknown = JSON.parse(safeLocalStorage.getItem(LEGACY_QUEUE_KEY) ?? '[]');
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function dropLegacy(ids: ReadonlySet<string>): void {
  const list = readLegacy();
  const rest = list.filter((req) => !ids.has(req.id));
  if (rest.length === list.length) return;
  if (rest.length > 0) safeLocalStorage.setItem(LEGACY_QUEUE_KEY, JSON.stringify(rest));
  else safeLocalStorage.removeItem(LEGACY_QUEUE_KEY);
}

/** Everything but the body; without undefined flags, so a cleared flag is gone from the row. */
function metaOf(req: QueuedRequest): Omit<SealedQueueRow, 'ct' | 'iv'> {
  const { body: _body, closed: _closed, unreadable: _unreadable, ...meta } = req;
  const rowId = req.method === 'POST' ? createdRow(req) : undefined;
  return Object.fromEntries(Object.entries({ ...meta, rowId }).filter(([, value]) => value !== undefined)) as Omit<SealedQueueRow, 'ct' | 'iv'>;
}

async function rowFor(req: QueuedRequest, key: CryptoKey | null): Promise<SealedQueueRow> {
  const old = known.get(req.id);
  // A closed entry keeps its ciphertext: only its flags or its path changed.
  if (req.closed) return { ...metaOf(req), ct: old?.ct, iv: old?.iv };
  if (req.body === undefined || !key) return metaOf(req);
  return { ...metaOf(req), ...(await sealJson(key, req.body, aadOf(req.id))) };
}

/** A sealed entry stays sealed; everything else goes where new entries go. */
const staysPlain = (req: QueuedRequest) => !STORES_SEALED && known.get(req.id)?.source !== 'sealed';

/** True for an entry that waits in a place new entries no longer go to. */
const isMisplaced = (source: Stored['source']) => (STORES_SEALED ? source !== 'sealed' : source === 'legacy');

/** Sealed: never an entry of another workspace (this key would lock its owner out), and a body only with a key. */
function mayStore(req: QueuedRequest, ctx: StoreContext): boolean {
  if (staysPlain(req)) return !req.closed;
  if (!ctx.workspaceId || req.workspaceId !== ctx.workspaceId) return false;
  const old = known.get(req.id);
  if (old && old.source !== 'sealed' && !ctx.ownerConfirmed) return false;
  return req.closed ? !!old?.ct : req.body === undefined || !!ctx.sealKey;
}

/** Stores what changed since the last call and drops what left the queue. *moveIn*: also moves entries that wait in a former place. Storage full: the writes stay queued in this tab, they just do not survive a reload. */
export async function storeQueue(queue: readonly QueuedRequest[], ctx: StoreContext, moveIn = false): Promise<void> {
  const ids = new Set(queue.map((req) => req.id));
  const removed = [...known.keys()].filter((id) => !ids.has(id));
  const changed = queue.filter((req) => {
    const old = known.get(req.id);
    return mayStore(req, ctx) && (old?.req !== req || (moveIn && isMisplaced(old.source)));
  });
  if (removed.length === 0 && (changed.length === 0 || !hasIdb())) return;
  try {
    if (hasIdb()) {
      // Before the transaction: awaiting WebCrypto inside would end it.
      const plain = changed.filter(staysPlain);
      const toSeal = changed.filter((req) => !staysPlain(req));
      const rows = await Promise.all(toSeal.map((req) => rowFor(req, ctx.sealKey)));
      await writeRows(rows, plain, removed);
      plain.forEach((req) => known.set(req.id, { req, source: 'plain' }));
      rows.forEach((row, i) => known.set(row.id, { req: toSeal[i], source: 'sealed', ct: row.ct, iv: row.iv }));
      dropLegacy(new Set(changed.map((req) => req.id)));
    }
    dropLegacy(new Set(removed));
    removed.forEach((id) => known.delete(id));
  } catch (err) {
    console.warn('[offlineQueue] Could not store queued writes:', err);
  }
}

/** One transaction, so an entry is always in exactly one place. An entry another tab sent meanwhile is gone from both and stays gone. */
async function writeRows(sealedRows: SealedQueueRow[], plainRows: QueuedRequest[], removed: string[]): Promise<void> {
  const legacy = new Set(readLegacy().map((req) => req.id));
  const ids = [...sealedRows, ...plainRows].map((row) => row.id);
  await db.transaction('rw', db.offlineQueue, db.sealedQueue, async () => {
    const [sealed, plain] = await Promise.all([db.sealedQueue.bulkGet(ids), db.offlineQueue.bulkGet(ids)]);
    const live = new Set(ids.filter((id, i) => !known.has(id) || !!sealed[i] || !!plain[i] || legacy.has(id)));
    await db.offlineQueue.bulkDelete([...sealedRows.map((row) => row.id), ...removed]);
    await db.sealedQueue.bulkDelete([...plainRows.map((row) => row.id), ...removed]);
    await db.sealedQueue.bulkPut(sealedRows.filter((row) => live.has(row.id)));
    await db.offlineQueue.bulkPut(plainRows.filter((row) => live.has(row.id)));
  });
}

async function openRow(row: SealedQueueRow, key: CryptoKey | null, fallbackKeys: FallbackKeys): Promise<QueuedRequest> {
  const { ct, iv, ...meta } = row;
  const { rowId: _rowId, ...open } = meta;
  if (!ct || !iv) return open;
  const before = known.get(row.id);
  if (before?.iv && !before.req.closed && bytesEqual(before.iv, iv)) return { ...open, body: before.req.body };
  if (!key) return { ...meta, closed: true };
  try {
    return { ...open, body: await openJson(key, ct, iv, aadOf(row.id), fallbackKeys) };
  } catch {
    return { ...meta, closed: true, unreadable: true };
  }
}

export interface StoredQueue {
  entries: QueuedRequest[];
  /** True for an id this tab knew as stored before this read: missing now, another tab sent it. */
  wasStored: (id: string) => boolean;
}

/** Reads every stored entry; bodies of *workspaceId* open under *key*, all others stay closed. Null when IndexedDB does not answer. */
export async function readQueue(key: CryptoKey | null, workspaceId: string | null, fallbackKeys: FallbackKeys): Promise<StoredQueue | null> {
  const next = new Map<string, Stored>(readLegacy().map((req) => [req.id, { req, source: 'legacy' }]));
  if (hasIdb()) {
    const stored = await Promise.all([db.offlineQueue.toArray(), db.sealedQueue.toArray()]).catch(() => null);
    if (!stored) return null;
    const [plain, sealed] = stored;
    plain.forEach((req) => next.set(req.id, { req, source: 'plain' }));
    const isOurs = (row: SealedQueueRow) => !!workspaceId && row.workspaceId === workspaceId;
    const opened = await Promise.all(sealed.map((row) => openRow(row, isOurs(row) ? key : null, fallbackKeys)));
    sealed.forEach((row, i) => next.set(row.id, { req: opened[i], source: 'sealed', ct: row.ct, iv: row.iv }));
  }
  const before = known;
  known = next;
  return { entries: [...next.values()].map((s) => s.req), wasStored: (id) => before.has(id) };
}

/** The queue without readable bodies, for a locked tab. An entry that could not be stored stays as it is: this tab holds its only copy. */
export function closeStored(queue: readonly QueuedRequest[]): QueuedRequest[] {
  return queue.map((req) => {
    const stored = known.get(req.id);
    if (!stored?.ct || stored.req !== req || req.closed) return req;
    const closed: QueuedRequest = { ...metaOf(req), closed: true };
    known.set(req.id, { ...stored, req: closed });
    return closed;
  });
}

/** Deletes entries from every place, known to this tab or not (another tab may have queued them). */
export async function forgetStored(ids: readonly string[]): Promise<void> {
  if (hasIdb()) await Promise.all([db.offlineQueue.bulkDelete([...ids]), db.sealedQueue.bulkDelete([...ids])]);
  dropLegacy(new Set(ids));
}

/** Empties the stored queue: the workspace it belongs to is replaced. */
export async function clearStored(): Promise<void> {
  safeLocalStorage.removeItem(LEGACY_QUEUE_KEY);
  if (hasIdb()) await Promise.all([db.offlineQueue.clear(), db.sealedQueue.clear()]);
  known = new Map();
}
