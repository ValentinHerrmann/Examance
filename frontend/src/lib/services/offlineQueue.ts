import { derived, get, writable } from 'svelte/store';
import { api, apiErrorMessage } from '#lib/api/client';
import { httpErrorStore } from '#lib/stores/httpErrorStore';
import { isUnlocked, isAuthenticated } from '#lib/stores/session';
import { workspaceIdStore, workspaceStatusStore } from '#lib/stores/workspaceState';
import { db } from '#lib/db/db';
import { translate } from '#lib/i18n';
import type { HeldReason, QueuedRequest } from '#lib/db/schema';
import type { ModuleName } from '#lib/stores/capabilities';
import { safeLocalStorage } from '#lib/utils/storage';
import { emitAllExamsChanged } from '#lib/stores/examChanges';
import { isSaveConflict, resolveSaveConflict } from '#lib/utils/saveConflict';

export type { QueuedRequest };

/** Former localStorage home of the queue; read once and moved into IndexedDB. */
const LEGACY_QUEUE_KEY = 'bg_offline_queue';
const hasIdb = () => typeof indexedDB !== 'undefined' && Boolean(db.offlineQueue);

/** In-memory mirror for synchronous readers; IndexedDB (`db.offlineQueue`) is what survives a reload. */
export const offlineQueue = writable<QueuedRequest[]>([]);

/** What IndexedDB holds, as this tab last wrote or read it; object identity tells changed entries apart. */
let persisted = new Map<string, QueuedRequest>();
let persisting: Promise<void> = Promise.resolve();

async function persist(queue: QueuedRequest[]): Promise<void> {
  if (!hasIdb()) return;
  const ids = new Set(queue.map((req) => req.id));
  const removed = [...persisted.keys()].filter((id) => !ids.has(id));
  const changed = queue.filter((req) => persisted.get(req.id) !== req);
  if (removed.length === 0 && changed.length === 0) return;
  try {
    await db.transaction('rw', db.offlineQueue, async () => {
      await db.offlineQueue.bulkDelete(removed);
      await db.offlineQueue.bulkPut(changed);
    });
    persisted = new Map(queue.map((req) => [req.id, req]));
  } catch (err) {
    // Storage full: the writes stay queued in this tab, they just do not survive a reload.
    console.warn('[offlineQueue] Could not persist queued writes:', err);
  }
}

/** Re-reads the stored queue: entries another tab replayed disappear here too, entries only this tab holds (never persisted) stay, and the legacy localStorage queue moves in once. */
async function hydrate(): Promise<void> {
  let legacy: QueuedRequest[] = [];
  try {
    legacy = JSON.parse(safeLocalStorage.getItem(LEGACY_QUEUE_KEY) ?? '[]');
  } catch {
    legacy = [];
  }
  const stored = hasIdb() ? await db.offlineQueue.toArray().catch(() => null) : null;
  if (stored === null && legacy.length === 0) return;
  const before = persisted;
  if (stored) persisted = new Map(stored.map((req) => [req.id, req]));
  offlineQueue.update((q) => {
    const onlyHere = q.filter((req) => !before.has(req.id) && !persisted.has(req.id));
    const byId = new Map([...legacy, ...(stored ?? q), ...onlyHere].map((req) => [req.id, req]));
    return [...byId.values()].sort((a, b) => a.timestamp - b.timestamp);
  });
  await persisting;
  if (legacy.length > 0) safeLocalStorage.removeItem(LEGACY_QUEUE_KEY);
}

if (typeof window !== 'undefined') {
  offlineQueue.subscribe((queue) => {
    persisting = persisting.then(() => persist(queue));
  });
  void hydrate(); // NOSONAR: top-level await would block every importer
}

let lastTimestamp = 0;

export function enqueueRequest(
  url: string,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE',
  body?: unknown,
  headers?: Record<string, string>,
  heldReason?: HeldReason
): void {
  lastTimestamp = Math.max(Date.now(), lastTimestamp + 1);
  const req: QueuedRequest = {
    id: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    url,
    method,
    body,
    ...(headers ? { headers } : {}),
    timestamp: lastTimestamp,
    workspaceId: get(workspaceIdStore) ?? undefined,
    ...(heldReason ? { held: true as const, heldReason } : {}),
  };
  offlineQueue.update((q) => [...q, req]);
}

/** The server takes no such data of this account, whose mode or switches changed elsewhere: never drop a queued write for it, never retry it on its own. Null for any other failure. */
function notTakenReason(err: unknown): HeldReason | null {
  const { code, body } = (err ?? {}) as { code?: unknown; body?: { detail?: { module?: ModuleName } } | null };
  if (code === 'ERR_RESULTS_IN_BROWSER') return { kind: 'storage' };
  if (code === 'ERR_ERASED_SINCE') return { kind: 'erasure' };
  if (code !== 'ERR_FEATURE_NOT_ALLOWED') return null;
  // `ensure_module` names the blocked module; without one it is the account's `server_results` switch.
  const module = body?.detail?.module;
  return module ? { kind: 'module', module } : { kind: 'storage' };
}

/** No response, a server-side failure or an explicit "later": a replay can succeed. Any other 4xx is refused again. */
export function isTransientError(err: unknown): boolean {
  const { code, status } = (err ?? {}) as { code?: unknown; status?: unknown };
  if (code === 'ERR_NETWORK') return true;
  return typeof status === 'number' && (status >= 500 || status === 408 || status === 429);
}

/** Fallback for a failed server write: queue it when a replay can succeed. Otherwise report it like a non-silent request and rethrow, so the caller never treats a refused write as saved. */
export function enqueueOrThrow(
  err: unknown,
  url: string,
  method: QueuedRequest['method'],
  body?: unknown,
  headers?: Record<string, string>
): void {
  const { status, message, code } = (err ?? {}) as { status?: unknown; message?: string; code?: string };
  if (method === 'DELETE' && status === 404) return; // already gone: the requested state
  const reason = notTakenReason(err);
  // A blocked module is reported at once: the account still stores its results on the server, so nothing moves this write on.
  if (reason?.kind !== 'storage' && !isTransientError(err)) {
    if (typeof status === 'number') httpErrorStore.showError(status, message, code);
    throw err;
  }
  enqueueRequest(url, method, body, headers, reason ?? undefined);
}

/** True when the workspace still has writes waiting for the server. */
export function hasQueuedWrites(workspaceId: string): boolean {
  return get(offlineQueue).some((req) => req.workspaceId === workspaceId);
}

/** Writes waiting for the server in the current workspace (the switch wizard refuses to start over them). */
export const pendingWritesCount = derived([offlineQueue, workspaceIdStore], ([$queue, $id]) =>
  $id ? $queue.filter((req) => req.workspaceId === $id && !req.held).length : 0
);

/** Held writes of the current workspace; they neither block a move nor count as waiting for a connection. */
export const heldWritesCount = derived([offlineQueue, workspaceIdStore], ([$queue, $id]) =>
  $id ? $queue.filter((req) => req.workspaceId === $id && req.held).length : 0
);

/** Why the held writes of the current workspace wait: storage location, a student erased since, blocked modules, and the last other refusal. */
export const heldReasons = derived([offlineQueue, workspaceIdStore], ([$queue, $id]) => {
  const out = { storage: false, erasure: false, modules: [] as ModuleName[], message: '' };
  for (const { heldReason: reason } of $id ? $queue.filter((req) => req.workspaceId === $id && req.held) : []) {
    if (reason?.kind === 'storage') out.storage = true;
    else if (reason?.kind === 'erasure') out.erasure = true;
    else if (reason?.kind === 'module' && !out.modules.includes(reason.module)) out.modules.push(reason.module);
    else if (reason?.kind === 'refused') out.message = reason.message;
  }
  return out;
});

/** Sends the held writes again, in their old order; whatever the server refuses is held again, with its reason. */
export async function releaseHeldWrites(): Promise<void> {
  await withQueueHeld(() => {
    const id = get(workspaceIdStore) ?? undefined;
    const isReleased = (req: QueuedRequest) => !!req.held && req.workspaceId === id;
    // For the whole batch: a write that waits behind the refused one names no reason of its own.
    const seen = get(offlineQueue).some((req) => isReleased(req) && req.heldReason?.kind === 'erasure') ? { erasureSeen: true as const } : {};
    offlineQueue.update((q) => q.map((req) => (isReleased(req) ? { ...req, held: undefined, heldReason: undefined, released: true, ...seen } : req)));
  });
  await flushOfflineQueue();
}

/** Drops the held writes: discarded by the teacher. */
export async function dropHeldWrites(): Promise<void> {
  const id = get(workspaceIdStore) ?? undefined;
  const isDropped = (req: QueuedRequest) => !!req.held && req.workspaceId === id;
  if (!get(offlineQueue).some((req) => req.held)) return;
  await withQueueHeld(async () => {
    const dropped = get(offlineQueue).filter(isDropped).map((req) => req.id);
    offlineQueue.update((q) => q.filter((req) => !dropped.includes(req.id)));
    // persist() deletes only ids this tab knows as stored.
    if (hasIdb()) await db.offlineQueue.bulkDelete(dropped).catch(() => {});
  });
}

/** Binds entries queued before the workspace manifest existed to the workspace just created. */
export function stampUnboundQueueEntries(workspaceId: string): void {
  offlineQueue.update((q) =>
    q.some((req) => !req.workspaceId) ? q.map((req) => ({ ...req, workspaceId: req.workspaceId ?? workspaceId })) : q
  );
}

/** Drops every queued write; called when the workspace they belong to is replaced. */
export function clearOfflineQueue(): void {
  offlineQueue.set([]);
}

/** Every string in a JSON value. */
function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  return value && typeof value === 'object' ? Object.values(value).flatMap(stringsIn) : [];
}

/** True when the write's path, query or body carries one of *ids* as a whole value. */
const isAbout = (req: QueuedRequest, ids: ReadonlySet<string>) => [...req.url.split(/[/?&=]/), ...stringsIn(req.body)].some((value) => ids.has(value));

const isPermanentDelete = (req: QueuedRequest) => req.method === 'DELETE' && req.url.includes('permanent=true');

/** GDPR erasure: drops every queued write of this workspace, waiting or held, that names any of *ids* (pseudonyms, student or submission ids) or a row such a write creates; the erasure's own deletes stay. Call inside `withQueueHeld`, after the deletes succeeded or were queued. */
export async function dropWritesAbout(ids: readonly string[]): Promise<void> {
  const about = new Set(ids);
  const workspaceId = get(workspaceIdStore) ?? undefined;
  const picked = new Set<string>();
  for (const req of get(offlineQueue)) {
    if (req.workspaceId !== workspaceId || isPermanentDelete(req) || !isAbout(req, about)) continue;
    picked.add(req.id);
    const created = (req.body as { id?: unknown } | null | undefined)?.id;
    if (typeof created === 'string') about.add(created);
  }
  if (picked.size === 0) return;
  offlineQueue.update((q) => q.filter((req) => !picked.has(req.id)));
  // persist() deletes only ids this tab knows as stored.
  if (hasIdb()) await db.offlineQueue.bulkDelete([...picked]);
}

/** True while a permanent delete naming any of *ids* still waits for the server. */
export function isErasureQueued(ids: readonly string[]): boolean {
  const about = new Set(ids);
  return get(offlineQueue).some((req) => isPermanentDelete(req) && isAbout(req, about));
}

/** A write of sealed course rows (seats, teams): whom they name shows only after decrypting them. */
const isSealedCourseWrite = (req: QueuedRequest) => req.method !== 'DELETE' && /^\/(courses|gradebook\/items)(\/|$)/.test(req.url);

/** True while sealed course rows (seats, teams) wait for the server. */
export const sealedCourseWritesWaiting = (): boolean =>
  get(offlineQueue).some((req) => req.workspaceId === (get(workspaceIdStore) ?? undefined) && isSealedCourseWrite(req));

/** Queued writes the server refused on replay; dropped (a replay cannot succeed) and shown by the root layout. */
export const rejectedWritesStore = writable<{ count: number; lastMessage: string; urls: string[] }>({ count: 0, lastMessage: '', urls: [] });

type ReplayOutcome = 'keep' | 'applied' | 'rejected' | 'conflict' | 'held';

/** keep: stop here and retry this entry and everything behind it later; conflict: saved elsewhere since it was read, stop here too and let the teacher choose (`settleQueuedConflict`); held: set aside, later entries go on. */
export function replayOutcome(req: Pick<QueuedRequest, 'method' | 'released'>, err: unknown): ReplayOutcome {
  const { status, code } = (err ?? {}) as { status?: unknown; code?: unknown };
  if (notTakenReason(err)) return 'held';
  if (isTransientError(err) || (typeof navigator !== 'undefined' && navigator.onLine === false)) return 'keep';
  if (typeof status !== 'number' || status === 0) return 'keep';
  // A lapsed session or a sign-in in another tab is not the write's fault: wait for it to be fixed.
  if (status === 401 || (status === 403 && typeof code === 'string' && code.startsWith('ERR_MFA'))) return 'keep';
  if (code === 'ERR_ACCOUNT_MISMATCH') return 'keep';
  if (isSaveConflict(err)) return 'conflict';
  if (req.method === 'DELETE' && status === 404) return 'applied'; // the target is already gone
  // The person was erased after this change: reported, and the teacher enters them anew.
  if (code === 'ERR_PERSON_ERASED') return 'rejected';
  // Never dropped unasked; a 409 included, since the server refused it before: the row there is another one.
  if (req.released) return 'held';
  // An earlier attempt landed before its response was lost.
  if (req.method === 'POST' && status === 409) return 'applied';
  return 'rejected';
}

/** How long the write waited, for the server to compare with erasures: a duration, so this device's clock may be wrong. */
function waitingHeaders(req: QueuedRequest): Record<string, string> {
  if (req.erasureSeen && isSealedCourseWrite(req)) return {};
  return { 'X-Waiting-Ms': String(Math.max(0, Math.round(Date.now() - req.timestamp))) };
}

function send(req: QueuedRequest): Promise<unknown> {
  // Silent: a replay is a background retry, and one modal per queued request would be a wall of dialogs.
  const opts = { silentError: true, headers: { ...req.headers, ...waitingHeaders(req) } };
  if (req.method === 'POST') return api.post(req.url, req.body, opts);
  if (req.method === 'PUT') return api.put(req.url, req.body, opts);
  if (req.method === 'PATCH') return api.patch(req.url, req.body, opts);
  return api.delete(req.url, opts);
}

/** `needs-choice` too: the owner check passed, and the mode-switch wizard waits for this queue to drain. */
const isFlushable = (state: string) => state === 'ok' || state === 'needs-choice';

/** Queue entries this session may replay now; empty when it is not signed in or does not own the workspace. */
function replayableEntries(): QueuedRequest[] {
  // Never replay against a session that isn't fully signed in: `online` fires readily on a tablet, and a sign-in in progress has demoted the access cookie, so replaying would burst 403s for replayable writes.
  if (!get(isUnlocked)) return [];
  // Only into the workspace the writes were made in, and only once the session has proven it owns it.
  if (!get(isAuthenticated) || !isFlushable(get(workspaceStatusStore).state)) return [];
  const workspaceId = get(workspaceIdStore);
  if (!workspaceId) return [];
  // Entries of another workspace stay untouched (never replayed here, dropped when it is replaced).
  return get(offlineQueue).filter((req) => req.workspaceId === workspaceId);
}

export interface QueuedConflict {
  req: QueuedRequest;
  err: unknown;
}

/** Entries whose conflict question is open in this tab: never sent (or asked about) twice meanwhile. */
const askingNow = new Set<string>();

/** Without its compare-and-set precondition and the open question: sent again, it overwrites the version saved elsewhere. */
export function withoutPrecondition(req: QueuedRequest): QueuedRequest {
  const { awaitingDecision: _asked, ...rest } = req;
  if (!rest.body || typeof rest.body !== 'object' || !('expected_updated_at' in rest.body)) return rest;
  const { expected_updated_at: _dropped, ...body } = rest.body as Record<string, unknown>;
  return { ...rest, body };
}

/** Asks about a replay's conflict (outside the replay's lock: a dialog must not hold up other tabs), then applies the answer to the stored queue: keep mine sends it again in its place without the precondition, take theirs deletes it; deciding later leaves it stored and flagged, so only a replay that may ask (`flushOfflineQueue({ ask: true })`) asks again. */
export async function settleQueuedConflict(conflict: QueuedConflict | null): Promise<void> {
  if (!conflict) return;
  const { req, err } = conflict;
  let answered = false;
  askingNow.add(req.id);
  await resolveSaveConflict(err, {
    keepMine: () =>
      withQueueHeld(() => {
        offlineQueue.update((q) => q.map((entry) => (entry.id === req.id ? withoutPrecondition(entry) : entry)));
        answered = true;
      }),
    takeTheirs: () =>
      withQueueHeld(async () => {
        offlineQueue.update((q) => q.filter((entry) => entry.id !== req.id));
        // persist() deletes only ids this tab knows as stored.
        if (hasIdb()) await db.offlineQueue.delete(req.id).catch(() => {});
        answered = true;
      }),
  }).finally(() => askingNow.delete(req.id));
  // Outside the held lock (the replay waits for it); also releases the writes held behind the answered one.
  if (answered) void flushOfflineQueue();
}

const isPersonErased = ({ err }: { err: unknown }) => (err as { code?: unknown } | null)?.code === 'ERR_PERSON_ERASED';

/** Shows what was refused; the erased person is the reason to name, since their papers and points then answer 404. */
function reportRejected(rejected: readonly { url: string; err: unknown }[]): void {
  if (rejected.length === 0) return;
  const erased = translate('errors.code.ERR_PERSON_ERASED');
  const last = rejected.at(-1)?.err;
  const text = rejected.some(isPersonErased) ? erased : (last as { message?: string } | null)?.message || String(last);
  rejectedWritesStore.update(({ count, lastMessage, urls }) => ({
    count: count + rejected.length,
    lastMessage: lastMessage === erased ? erased : text,
    urls: [...urls, ...rejected.map(({ url }) => url)],
  }));
}

/** Sends one entry; null when it went through. */
async function replayOne(req: QueuedRequest): Promise<{ outcome: ReplayOutcome; err: unknown } | null> {
  try {
    await send(req);
    return null;
  } catch (err) {
    return { outcome: replayOutcome(req, err), err };
  }
}

/** Removes the replayed entries and flags the conflicting one and the held ones, which stay stored until the teacher answers. */
async function storeReplayed(processed: Set<string>, asked: string | undefined, held: ReadonlyMap<string, HeldReason | undefined>): Promise<void> {
  const flag = (req: QueuedRequest): QueuedRequest => {
    if (held.has(req.id)) return { ...req, held: true, released: undefined, heldReason: held.get(req.id) };
    return req.id === asked && !req.awaitingDecision ? { ...req, awaitingDecision: true } : req;
  };
  // update(), not set(): writes queued while this ran must survive. A new object for the flagged entry, so persist() writes it.
  offlineQueue.update((q) => q.filter((req) => !processed.has(req.id)).map(flag));
  // Entries another tab queued are not in this tab's `persisted` set, so they are deleted from IndexedDB explicitly.
  if (hasIdb()) await db.offlineQueue.bulkDelete([...processed]).catch(() => {});
  await persisting;
  // Replayed writes changed what exam pages show (issue #414).
  if (processed.size > 0) emitAllExamsChanged();
}

/** The path of the row a write is about: a POST names its row in the body, clearing a grading is about the whole submission. */
function targetOf(req: QueuedRequest): string {
  const path = req.url.split('?')[0];
  if (req.method !== 'POST') return path.replace(/\/grading$/, '');
  const { id, pseudonym_hmac: pseudonym } = (req.body ?? {}) as { id?: unknown; pseudonym_hmac?: unknown };
  const row = id ?? pseudonym;
  return typeof row === 'string' ? `${path}/${row}` : path;
}

const covers = (outer: string, inner: string) => inner === outer || inner.startsWith(`${outer}/`);

/** What to do with a write queued after held ones: `hold` when sent first the held one would later undo it (or it needs the held row), `supersedes` lists the held entries a permanent delete makes void. Whole exams and courses are no results: their deletes always go. */
function behindHeld(req: QueuedRequest, heldWrites: readonly QueuedRequest[]): { hold: boolean; supersedes: string[] } {
  const target = targetOf(req);
  const isDelete = req.method === 'DELETE';
  if (isDelete && target.split('/').length <= 3) return { hold: false, supersedes: [] };
  const inside = isDelete ? heldWrites.filter((h) => covers(target, targetOf(h))) : [];
  const outside = heldWrites.some((h) => covers(targetOf(h), target) && !inside.includes(h));
  if (isDelete && !outside && req.url.includes('permanent=true')) return { hold: false, supersedes: inside.map((h) => h.id) };
  return { hold: outside || inside.length > 0, supersedes: [] };
}

/** True when the server missed a row (404) that a held write creates, e.g. grades on a new grade item: the write waits with it. */
function needsHeldRow(req: QueuedRequest, err: unknown, heldWrites: readonly QueuedRequest[]): boolean {
  if ((err as { status?: unknown } | null)?.status !== 404) return false;
  return isAbout(req, new Set(heldWrites.map((h) => targetOf(h).split('/').at(-1) ?? '')));
}

/** What one replay did so far. */
interface ReplayRun {
  ask: boolean;
  processed: Set<string>;
  rejected: { url: string; err: unknown }[];
  held: Map<string, HeldReason | undefined>;
  /** Every held write, those from before this run included. */
  heldWrites: QueuedRequest[];
  conflict: QueuedConflict | null;
}

function holdWrite(run: ReplayRun, req: QueuedRequest, reason?: HeldReason): void {
  run.held.set(req.id, reason);
  run.heldWrites.push(req);
}

/** Books how sending *req* ended (`null`: it went through); false when it stays, *and everything queued behind it*, in order. */
function bookOutcome(run: ReplayRun, req: QueuedRequest, supersedes: readonly string[], failure: Awaited<ReturnType<typeof replayOne>>): boolean {
  if (failure?.outcome === 'keep') return false;
  if (failure?.outcome === 'conflict') {
    run.conflict = { req, err: failure.err };
    return false;
  }
  if (failure?.outcome === 'held') {
    holdWrite(run, req, notTakenReason(failure.err) ?? { kind: 'refused', message: apiErrorMessage(failure.err, String(failure.err)) });
    return true;
  }
  if (failure?.outcome === 'rejected') {
    if (needsHeldRow(req, failure.err, run.heldWrites)) {
      holdWrite(run, req);
      return true;
    }
    run.rejected.push({ url: req.url, err: failure.err });
  }
  [req.id, ...supersedes].forEach((id) => run.processed.add(id));
  return true;
}

/** Sends one entry or sets it aside; false when the replay ends here. */
async function replayEntry(run: ReplayRun, req: QueuedRequest): Promise<boolean> {
  if (!get(isUnlocked)) return false;
  if (req.held) return true;
  const behind = behindHeld(req, run.heldWrites);
  if (behind.hold) {
    holdWrite(run, req);
    return true;
  }
  // An open question holds back everything queued behind it: sending later writes first would break their order.
  if (req.awaitingDecision && (!run.ask || askingNow.has(req.id))) return false;
  return bookOutcome(run, req, behind.supersedes, await replayOne(req));
}

/** *ask*: an entry still awaiting the teacher's answer is sent (and asked about) again; otherwise it stops the replay unsent. */
async function replay(ask: boolean): Promise<QueuedConflict | null> {
  const pending = replayableEntries();
  if (pending.length === 0) return null;
  const run: ReplayRun = { ask, processed: new Set(), rejected: [], held: new Map(), heldWrites: pending.filter((req) => req.held), conflict: null };
  try {
    for (const req of pending) if (!(await replayEntry(run, req))) break;
  } finally {
    await storeReplayed(run.processed, run.conflict?.req.id, run.held);
  }
  reportRejected(run.rejected);
  return run.conflict;
}

/** One replay per browser (F4): tabs share the stored queue, so two concurrent runs would send entries twice. */
async function replayExclusively(ask: boolean): Promise<QueuedConflict | null> {
  if (typeof navigator === 'undefined' || !navigator.locks) return replay(ask);
  return navigator.locks.request('examance-offline-queue', async () => {
    await hydrate();
    return replay(ask);
  });
}

/** Runs `op` while no tab replays the queue (the replay's own Web Lock), on a freshly read queue, and waits until its rewrites are stored; for the pseudonym re-key (issue #177). Never call `flushOfflineQueue` inside `op`: it waits for this lock. */
export async function withQueueHeld<T>(op: () => T | Promise<T>): Promise<T> {
  const run = async () => {
    await hydrate();
    const result = await op();
    await persisting;
    return result;
  };
  if (typeof navigator === 'undefined' || !navigator.locks) return run();
  return navigator.locks.request('examance-offline-queue', run);
}

/** Rewrites queued writes in place, keeping their id and order; `next` returns the new url and body, or null to leave an entry. */
export function rewriteQueued(next: (req: QueuedRequest) => Pick<QueuedRequest, 'url' | 'body'> | null): void {
  offlineQueue.update((q) =>
    q.map((req) => {
      const changed = next(req);
      return changed ? { ...req, ...changed } : req;
    })
  );
}

let flushing: Promise<void> | null = null;

/** Replays the current workspace's queued writes in order; concurrent callers share one run. *ask*: a write whose conflict the teacher left for later is sent and asked about again (an opened workspace, an explicit "sync now"); background replays never ask twice. */
export function flushOfflineQueue({ ask = false }: { ask?: boolean } = {}): Promise<void> {
  flushing ??= replayExclusively(ask)
    .then((conflict) => void settleQueuedConflict(conflict))
    .finally(() => {
      flushing = null;
    });
  return flushing;
}

const FLUSH_INTERVAL_MS = 60_000;
let flushTimer: ReturnType<typeof setInterval> | null = null;

if (typeof window !== 'undefined') {
  window.addEventListener('online', () => {
    void flushOfflineQueue();
  });
  // A tab coming back into view replays at once instead of at the next tick; the interval keeps running while hidden (an empty queue costs no request).
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && navigator.onLine && isFlushable(get(workspaceStatusStore).state)) void flushOfflineQueue();
  });
  // `online` alone misses a server that was down while the network was up: also flush whenever the workspace opens, and periodically while it is open.
  workspaceStatusStore.subscribe(({ state }) => {
    if (isFlushable(state)) {
      flushTimer ??= setInterval(() => {
        if (navigator.onLine) void flushOfflineQueue();
      }, FLUSH_INTERVAL_MS);
      void flushOfflineQueue({ ask: true });
    } else if (flushTimer !== null) {
      clearInterval(flushTimer);
      flushTimer = null;
    }
  });
}
