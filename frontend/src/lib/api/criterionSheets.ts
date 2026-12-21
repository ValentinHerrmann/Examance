/** Criterion sheets (issue #387, docs/dev/criterion_sheets.md): the account's library, sharing, copies and resync. Online-only on purpose (never the offline queue); every call is `silentError`, so the page reports inline. */

import type { RubricContent } from '#lib/db/schema';
import { mapNetwork, type NetworkInfo } from '#lib/sharing/forkNetwork';
import { trashHeaders, type DeleteOptions } from '#lib/trash/group';
import { api } from './client';

export interface CriterionSheet {
  id: string;
  name: string;
  content: RubricContent;
  isPublic: boolean;
  copiedFromId: string | null;
  /** Own copies: the source changed since the last sync; null when there is no reachable source. */
  updateAvailable: boolean | null;
  updatedAt: string;
}

/** Another account's shared sheet: read-only, only ever copied. */
export interface SharedCriterionSheet {
  id: string;
  name: string;
  content: RubricContent;
  updatedAt: string;
  /** Its place among the forks of one original (issue #251); never names anyone. */
  network: NetworkInfo | null;
}

interface RawSheet {
  id: string;
  name: string;
  content: RubricContent;
  is_public: boolean;
  copied_from_id: string | null;
  update_available?: boolean | null;
  updated_at: string;
}

const toSheet = (raw: RawSheet): CriterionSheet => ({
  id: raw.id,
  name: raw.name,
  content: raw.content,
  isPublic: raw.is_public,
  copiedFromId: raw.copied_from_id,
  updateAvailable: raw.update_available ?? null,
  updatedAt: raw.updated_at,
});

const quiet = { silentError: true };
const BASE = '/criterion-sheets';

export async function listCriterionSheets(): Promise<CriterionSheet[]> {
  return (await api.get<RawSheet[]>(BASE, quiet)).map(toSheet);
}

export async function getCriterionSheet(id: string): Promise<CriterionSheet> {
  return toSheet(await api.get<RawSheet>(`${BASE}/${id}`, quiet));
}

export async function createCriterionSheet(name: string, content: RubricContent, id: string = crypto.randomUUID()): Promise<CriterionSheet> {
  return toSheet(await api.post<RawSheet>(BASE, { id, name, content }, quiet));
}

/** With *expectedUpdatedAt* (the `updatedAt` last read or saved) a sheet changed elsewhere since answers 412 `ERR_SEALED_ROW_STALE` instead of being overwritten. */
export async function updateCriterionSheet(id: string, changes: { name?: string; content?: RubricContent }, expectedUpdatedAt?: string): Promise<CriterionSheet> {
  const body = expectedUpdatedAt ? { ...changes, expected_updated_at: expectedUpdatedAt } : changes;
  return toSheet(await api.patch<RawSheet>(`${BASE}/${id}`, body, quiet));
}

export async function deleteCriterionSheet(id: string, opts: DeleteOptions = {}): Promise<void> {
  await api.delete(`${BASE}/${id}`, { ...quiet, headers: trashHeaders(opts) });
}

export async function setCriterionSheetShared(id: string, shared: boolean): Promise<CriterionSheet> {
  return toSheet(await api.put<RawSheet>(`${BASE}/${id}/sharing`, { shared }, quiet));
}

export async function listSharedCriterionSheets(): Promise<SharedCriterionSheet[]> {
  const rows = await api.get<{ id: string; name: string; content: RubricContent; updated_at: string; network?: unknown }[]>(`${BASE}/shared`, quiet);
  return rows.map((r) => ({ id: r.id, name: r.name, content: r.content, updatedAt: r.updated_at, network: mapNetwork(r.network) }));
}

export async function copyCriterionSheet(id: string): Promise<CriterionSheet> {
  return toSheet(await api.post<RawSheet>(`${BASE}/${id}/copy`, undefined, quiet));
}

/** Takes the source's content; a copy changed since its last sync answers 409 `ERR_CRITERION_SHEET_CHANGED` unless *force*. */
export async function resyncCriterionSheet(id: string, force = false): Promise<CriterionSheet> {
  return toSheet(await api.post<RawSheet>(`${BASE}/${id}/resync`, { force }, quiet));
}
