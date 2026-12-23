/** The workspace manifest: one IndexedDB row saying whose key sealed the data and the last storage mode (an offline copy only). A session opens the workspace only if it owns it; a workspace from the discontinued local mode is never opened, only deleted. Invariants and detail: docs/dev/storage_modes.md ("Workspace manifest and owner binding"). */

import { apiOrigin } from '#lib/api/origin';
import { get } from 'svelte/store';
import { db, localResultTables, vaultTables } from './db';
import type { WorkspaceManifestRecord, WorkspaceOwner } from './schema';
import { decrypt, encrypt } from '#lib/crypto/aesGcm';
import { hasLegacyLocalVault, removeLegacyLocalVault, sessionFallbackKeys, sessionStore } from '#lib/stores/session';
import {
  armStorageModeSwitch,
  disarmStorageModeSwitch,
  forgetLegacyCachedMode,
  legacyCachedMode,
  storagePolicyStore,
  type StorageMode,
} from '#lib/stores/storagePolicy';
import {
  AccountMismatchError,
  allowedModesFrom,
  cachedCapabilities,
  capabilitiesStore,
  clearCapabilities,
  fetchCapabilities,
  loadCapabilities,
  type Capabilities,
} from '#lib/stores/capabilities';
import { workspaceIdStore, workspaceStatusStore, type WorkspaceStatus } from '#lib/stores/workspaceState';
import { clearOfflineQueue, hasQueuedWrites, stampUnboundQueueEntries } from '#lib/services/offlineQueue';
import { clearRecentValues } from '#lib/utils/recentValues';
import { safeLocalStorage } from '#lib/utils/storage';
import { sweepLocalTrash } from '#lib/trash/localTrash';

/** Mirror of the current workspace id in localStorage: other tabs reload when it changes (`workspaceSync.ts`). */
export const WORKSPACE_ID_KEY = 'bg_workspace_id';

const CANARY_TEXT = 'examance-workspace-canary-v1';
const encoder = new TextEncoder();
const decoder = new TextDecoder();

type ManifestMode = WorkspaceManifestRecord['mode'];

/** Publishes the account's mode to the store every repository routes by. */
export function applyMode(mode: StorageMode | null): void {
  if (get(storagePolicyStore).storageMode === mode) return;
  try {
    storagePolicyStore.commitStorageMode(mode, armStorageModeSwitch());
  } finally {
    disarmStorageModeSwitch();
  }
}

function publishId(manifest: WorkspaceManifestRecord): void {
  workspaceIdStore.set(manifest.workspaceId);
  if (safeLocalStorage.getItem(WORKSPACE_ID_KEY) !== manifest.workspaceId) {
    safeLocalStorage.setItem(WORKSPACE_ID_KEY, manifest.workspaceId);
  }
}

function newManifest(mode: ManifestMode): WorkspaceManifestRecord {
  return {
    id: 'current',
    workspaceId: crypto.randomUUID(),
    mode,
    owner: null,
    canaryCt: null,
    canaryIv: null,
    createdAt: new Date().toISOString(),
  };
}

/** True when no data table holds a row; the manifest and the compiled-PDF cache (rebuilt by any compile) do not count. */
export async function workspaceIsEmpty(): Promise<boolean> {
  if (!db.exams) return true;
  const counts = await Promise.all(vaultTables().filter((t) => t !== db.compiledPdfs).map((t) => t.count()));
  return counts.every((n) => n === 0);
}

/** Result rows held in this browser (what `hybrid` keeps local: exam results, courses, gradebook, participation); what a move carries. */
export async function localResultCount(): Promise<number> {
  if (!db.examStudents) return 0;
  // A blob row is part of its submission's entry, not an entry of its own.
  const counts = await Promise.all(localResultTables().filter((t) => t !== db.submissionBlobs).map((t) => t.count()));
  return counts.reduce((a, b) => a + b, 0);
}

/** Rows that exist nowhere but here: local results plus browser-trash entries still in their grace period (still restorable). Never discard a workspace holding any without asking. */
export async function localOnlyCount(): Promise<number> {
  const live = db.trash ? await db.trash.where('purgeAfter').aboveOrEqual(new Date().toISOString()).count() : 0;
  return (await localResultCount()) + live;
}

/** Loads the manifest, creating it on first use. A browser from before the manifest gets the mode it had cached, so legacy local data is recognised (`'all-local'`, the old default) and a former hybrid browser keeps knowing that its results are real data. */
export async function loadWorkspace(): Promise<WorkspaceManifestRecord> {
  if (!db.isOpen()) await db.open();
  // Counting every vault table is needed only to create the manifest, so the usual boot reads one row (issue #414).
  const manifest = (await db.workspace.get('current')) ?? (await createManifest());
  forgetLegacyCachedMode();
  publishId(manifest);
  return manifest;
}

async function createManifest(): Promise<WorkspaceManifestRecord> {
  const empty = await workspaceIsEmpty();
  return db.transaction('rw', db.workspace, async () => {
    // Another tab may have created it while the tables were counted.
    const existing = await db.workspace.get('current');
    if (existing) return existing;
    const legacy = legacyCachedMode();
    // Only data makes a cached mode matter: an empty browser has nothing to protect.
    const fresh = newManifest(empty ? null : legacy);
    await db.workspace.put(fresh);
    return fresh;
  });
}

/**
 * Replaces the whole workspace with an empty one in one transaction (tables plus manifest, so a failure changes nothing),
 * clears the offline queue (its writes belong to the old workspace) and claims the new one for the current session.
 * @throws when IndexedDB refuses.
 */
export async function replaceWorkspace(mode: StorageMode | null): Promise<WorkspaceManifestRecord> {
  if (!db.isOpen()) await db.open();
  const manifest = newManifest(mode);
  const tables = [...vaultTables(), db.workspace];
  await db.transaction('rw', tables, async () => {
    await Promise.all(tables.map((t) => t.clear()));
    await db.workspace.put(manifest);
  });
  const { clearCompileCache } = await import('#lib/latex/compileCache');
  clearCompileCache();
  await clearOfflineQueue();
  // The suggestions belong to whoever used the old workspace.
  clearRecentValues();
  publishId(manifest);
  if (get(sessionStore).sessionKey) return claim(manifest);
  return manifest;
}

/** Stores the account's mode as this browser's offline copy. */
export async function rememberMode(mode: StorageMode): Promise<void> {
  if (!db.isOpen()) await db.open();
  await db.workspace.update('current', { mode });
}

function sessionIdentity(): WorkspaceOwner {
  const s = get(sessionStore);
  return {
    kind: 'account',
    accountId: s.teacherId ?? s.email,
    // Informational only (issue #198): this browser origin already scopes IndexedDB, and the API follows from it.
    backendOrigin: apiOrigin() || (typeof location === 'undefined' ? null : location.origin),
    accountEmail: s.email,
  };
}

async function claim(manifest: WorkspaceManifestRecord): Promise<WorkspaceManifestRecord> {
  const key = get(sessionStore).sessionKey;
  if (!key) throw new Error('Cannot claim the workspace without a session key.');
  const { ciphertext, iv } = await encrypt(key, encoder.encode(CANARY_TEXT));
  const claimed: WorkspaceManifestRecord = {
    ...manifest,
    owner: sessionIdentity(),
    canaryCt: ciphertext,
    canaryIv: iv,
  };
  await db.workspace.put(claimed);
  return claimed;
}

async function canaryOpens(manifest: WorkspaceManifestRecord): Promise<boolean> {
  if (!manifest.canaryCt || !manifest.canaryIv) return false;
  try {
    const plain = await decrypt(get(sessionStore).sessionKey, manifest.canaryCt, manifest.canaryIv, sessionFallbackKeys());
    return decoder.decode(plain) === CANARY_TEXT;
  } catch {
    return false;
  }
}

/** Unclaimed legacy workspace: true when its first sealed record opens with the session key (or there is none). */
async function existingDataOpens(): Promise<boolean> {
  const key = get(sessionStore).sessionKey;
  for (const table of vaultTables()) {
    // Score payloads carry row-bound AAD, so a bare decrypt would read as "foreign data".
    if (table === db.exerciseScores || table === db.gradingReviews) continue;
    const sealed = await table
      .filter((r: { payloadCt?: Uint8Array; payloadIv?: Uint8Array }) => !!r.payloadCt && !!r.payloadIv)
      .first();
    if (!sealed) continue;
    try {
      await decrypt(key, sealed.payloadCt, sealed.payloadIv, sessionFallbackKeys());
      return true;
    } catch {
      return false;
    }
  }
  return true;
}

function sameAccount(a: WorkspaceOwner | null, b: WorkspaceOwner): boolean {
  if (!a) return false;
  // A tab restored before teacherId was shared across tabs may only know the e-mail; either matches. `backendOrigin` is not compared: older manifests hold the API host of a server address that no longer exists (issue #198).
  return a.accountId === b.accountId || (!!a.accountEmail && a.accountEmail === b.accountEmail);
}

/** The workspace claimed by exactly this account; by id, since an address can be registered again (a claim without an id holds the address). */
async function manifestOf(accountId: string, accountEmail: string): Promise<WorkspaceManifestRecord | null> {
  const manifest = await currentManifest();
  const owner = manifest?.owner?.accountId;
  return manifest && (owner === accountId || owner === accountEmail) ? manifest : null;
}

/** Whether this browser holds data of the account; asked before its keys are open. */
export async function holdsDataOf(accountId: string, accountEmail: string): Promise<boolean> {
  const manifest = await manifestOf(accountId, accountEmail);
  return manifest !== null && (hasQueuedWrites(manifest.workspaceId) || !(await workspaceIsEmpty()));
}

/** The canary the account's last session left in this browser; null without one. */
export async function canaryOf(accountId: string, accountEmail: string): Promise<{ ct: Uint8Array; iv: Uint8Array } | null> {
  const manifest = await manifestOf(accountId, accountEmail);
  return manifest?.canaryCt && manifest.canaryIv ? { ct: manifest.canaryCt, iv: manifest.canaryIv } : null;
}

function isLegacyLocal(manifest: WorkspaceManifestRecord): boolean {
  return manifest.mode === 'all-local' || manifest.owner?.kind === 'local-vault';
}

/** Owner binding: may this session open this browser's data? Takes over what holds nothing worth keeping. */
async function checkOwner(manifest: WorkspaceManifestRecord): Promise<WorkspaceStatus> {
  // Counted only on the paths that need it: the owner's own workspace opens without touching the tables (issue #414).
  let emptyCount: Promise<boolean> | undefined;
  const isEmpty = () => (emptyCount ??= workspaceIsEmpty());
  const pendingWrites = hasQueuedWrites(manifest.workspaceId);

  if (isLegacyLocal(manifest) || (!manifest.owner && hasLegacyLocalVault() && !(await isEmpty()))) {
    const empty = await isEmpty();
    if (empty && !pendingWrites) {
      await discardLegacyLocalWorkspace();
      return { state: 'ok' };
    }
    return { state: 'blocked', reason: 'legacy-local' };
  }

  const identity = sessionIdentity();
  const unclaimed = !manifest.owner || !manifest.canaryCt;
  const keyOk = unclaimed ? await existingDataOpens() : await canaryOpens(manifest);
  const accountOk = unclaimed || sameAccount(manifest.owner, identity);
  if (keyOk && accountOk) {
    if (unclaimed) await claim(manifest);
    // Only now, with the owner confirmed, may writes queued before the manifest existed join it.
    stampUnboundQueueEntries(manifest.workspaceId);
    return { state: 'ok' };
  }

  // Someone else's workspace. Nothing in it worth keeping: take it over.
  if (!pendingWrites && ((await isEmpty()) || (await localOnlyCount()) === 0)) {
    // Without local results or browser trash the tables hold only a cache of the other account's server data.
    await replaceWorkspace(null);
    return { state: 'ok' };
  }
  if (pendingWrites) return { state: 'blocked', reason: 'pending-writes' };
  return { state: 'blocked', reason: keyOk ? 'foreign-account' : 'foreign-key' };
}

/** Admins hold no exams or results (issue #58): never check, claim or replace this browser's workspace (it may hold a teacher's data) and never ask for a mode. The capabilities load only binds the tab to its account. */
async function openAdminSession(): Promise<WorkspaceStatus> {
  applyMode(null);
  try {
    await loadCapabilities();
  } catch (err) {
    if (err instanceof AccountMismatchError) return lockForeignSession();
    console.warn('[workspace] could not load capabilities', err);
  }
  return { state: 'admin' };
}

type ModeChoice = { mode: StorageMode | null; allowed: StorageMode[] };

/** The account's mode and allowed modes from a fresh capabilities answer, published for the UI. */
function serverModes(caps: Capabilities): ModeChoice {
  capabilitiesStore.set(caps);
  return { mode: caps.storageMode, allowed: allowedModesFrom(caps) };
}

/** Offline: the last answer this tab or browser saw. */
async function cachedModes(err: unknown): Promise<ModeChoice> {
  console.warn('[workspace] could not load capabilities, using the cached mode', err);
  const cached = cachedCapabilities();
  // The UI renders from the store: a reload left it empty, a previous account may have filled it.
  capabilitiesStore.set(cached);
  const current = await currentManifest();
  const mode = cached?.storageMode ?? (current?.mode === 'all-server' || current?.mode === 'hybrid' ? current.mode : null);
  // Without any cached answer, trust the mode this browser last worked in rather than allowing nothing, which would strand an offline tab in a choice it cannot make.
  if (cached) return { mode, allowed: allowedModesFrom(cached) };
  return { mode, allowed: mode ? [mode] : [] };
}

async function decide(): Promise<WorkspaceStatus> {
  if (!get(sessionStore).sessionKey) return { state: 'unchecked' };
  if (get(sessionStore).role === 'admin') return openAdminSession();

  // Asked while the local owner check runs (issue #414); published only once the owner is confirmed, as before.
  const answer = fetchCapabilities().then(
    (caps) => ({ caps, err: null }),
    (err: unknown) => ({ caps: null, err }),
  );
  const manifest = await loadWorkspace();
  const owner = await checkOwner(manifest);
  if (owner.state !== 'ok') return owner;

  // The account's mode, from the server. Offline, fall back to the last answer this tab or browser saw.
  const { caps, err } = await answer;
  if (!caps && err instanceof AccountMismatchError) return lockForeignSession();
  const { mode, allowed } = caps ? serverModes(caps) : await cachedModes(err);

  if (!mode || !allowed.includes(mode)) {
    applyMode(null);
    return { state: 'needs-choice' };
  }
  applyMode(mode);
  await rememberMode(mode);
  // Expired browser trash goes even if Trash is never opened (issue #289); a failed sweep never blocks opening.
  await sweepLocalTrash().catch((err) => console.warn('[workspace] could not sweep the browser trash', err));
  return { state: 'ok' };
}

/** Another tab signed in as a different account, so this tab's server session now belongs to that account. Drop this tab's keys and answer without signing out: logging out would end the other tab's session, which is the one the cookie now belongs to. */
function lockForeignSession(): WorkspaceStatus {
  clearCapabilities();
  // Not `lock()`: that broadcasts and would also drop the keys of the tab that owns the cookie now.
  sessionStore.reset();
  if (typeof window !== 'undefined' && window.location.pathname !== '/unlock') window.location.href = '/unlock';
  return { state: 'unchecked' };
}

/** Re-asks the server what the account may use (admins change its switches at any time); runs whenever the tab refocuses. Only a changed answer re-runs `openWorkspace()`, which asks for a new mode if the current one is no longer allowed. Offline, nothing changes. */
export function refreshCapabilities(): Promise<void> {
  return serialized(refreshCapabilitiesNow);
}

async function refreshCapabilitiesNow(): Promise<void> {
  const state = get(workspaceStatusStore).state;
  if (!get(sessionStore).sessionKey || (state !== 'ok' && state !== 'needs-choice' && state !== 'admin')) return;
  const before = cachedCapabilities();
  let caps;
  try {
    caps = await loadCapabilities();
  } catch (err) {
    if (err instanceof AccountMismatchError) workspaceStatusStore.set(lockForeignSession());
    return;
  }
  const changed =
    caps.storageMode !== before?.storageMode ||
    allowedModesFrom(caps).join() !== (before ? allowedModesFrom(before).join() : '');
  if (changed) await openWorkspaceNow();
}

/** One workspace decision at a time: a refocus refresh racing an unlock could publish a stale status (F17). */
let queue: Promise<unknown> = Promise.resolve();
function serialized<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
}

/** Checks that the unlocked session owns this browser's workspace, loads the account's storage mode and publishes the result. Call after every unlock and before routes touch the vault. */
export function openWorkspace(): Promise<WorkspaceStatus> {
  return serialized(openWorkspaceNow);
}

async function openWorkspaceNow(): Promise<WorkspaceStatus> {
  let status: WorkspaceStatus;
  try {
    status = await decide();
  } catch (err) {
    // Not proof of a foreign owner (that is decided in checkOwner): offer a retry, never the reset.
    console.error('[workspace] opening the workspace failed', err);
    status = { state: 'blocked', reason: 'error' };
  }
  workspaceStatusStore.set(status);
  return status;
}

/** Read-only view of the manifest. */
export async function currentManifest(): Promise<WorkspaceManifestRecord | undefined> {
  if (!db.isOpen()) await db.open();
  return db.workspace.get('current');
}

/** Deletes a workspace of the discontinued local mode and its passphrase parameters. */
async function discardLegacyLocalWorkspace(): Promise<void> {
  await replaceWorkspace(null);
  removeLegacyLocalVault();
}

/** The blocked screen's last resort: drop this browser's data and claim an empty workspace for the current session, then load the account's mode again. Destroys data the session cannot use anyway. */
export function resetWorkspaceForCurrentSession(): Promise<void> {
  return serialized(async () => {
    const manifest = await loadWorkspace();
    if (isLegacyLocal(manifest) || hasLegacyLocalVault()) await discardLegacyLocalWorkspace();
    else await replaceWorkspace(null);
    await openWorkspaceNow();
  });
}

/** What a blocked screen may say about this browser's workspace (the manifest holds no secrets). */
export interface WorkspaceSummary {
  mode: ManifestMode;
  accountEmail: string | null;
  backendOrigin: string | null;
  hasData: boolean;
  /** Local results plus live browser-trash entries: what a reset would destroy for good. */
  localResults: number;
}

export async function describeWorkspace(): Promise<WorkspaceSummary> {
  const manifest = await loadWorkspace();
  return {
    mode: manifest.mode,
    accountEmail: manifest.owner?.accountEmail ?? null,
    backendOrigin: manifest.owner?.backendOrigin ?? null,
    hasData: !(await workspaceIsEmpty()),
    localResults: await localOnlyCount(),
  };
}
