/** Exam sharing and forks (issue #251, docs/dev/exam_sharing.md): share own exams with every account, browse, preview and copy shared ones, update and unlink forks. Online-only like exercise sharing (never the offline queue); every call is `silentError`, the callers report inline. */

import type { ExamRecord, ExerciseRecord } from '#lib/db/schema';
import type { McGroup } from '#lib/db/dbEncryption';
import { mapApiToExamRecord, NEW_EXAM } from '#lib/exam/examMapping';
import { mapRemoteMcGroups } from '#lib/exam/examContext';
import { structureFromExam, type ExamStructureView } from '#lib/exam/examStructure';
import { defaultRetentionUntil } from '#lib/exam/retention';
import { retentionWindow } from '#lib/stores/capabilities';
import { mapApiToExerciseRecord } from '#lib/exercise-library/exerciseMapping';
import { mapNetwork, type NetworkInfo } from '#lib/sharing/forkNetwork';
import { errorStatus } from '#lib/utils/errorText';
import { api } from './client';
import type { ApiSchemas, ExamApi } from './schemas';

const QUIET = { silentError: true };

/** Another account's shared exam in the shared view: what it prints, its size and who shared it. */
export interface SharedExamSummary {
  id: string;
  exam: ExamRecord;
  exerciseCount: number;
  totalPoints: number;
  versionLabels: string[];
  sharedAt: string | null;
  sharedByEmail: string;
  network: NetworkInfo | null;
}

/** Everything a shared exam prints, for the preview and the update diff; read only. */
export interface SharedExamDetail {
  id: string;
  exam: ExamRecord;
  /** Every version's exercises, placed as in the exam. */
  exercises: ExerciseRecord[];
  mcGroups: McGroup[];
  sharedByEmail: string;
  /** Echoed by a resync: the content the teacher reviewed. */
  fingerprint: string;
}

export type ExamSyncState = 'up_to_date' | 'update_available' | 'source_unavailable';

export interface ExamSyncStatus {
  examId: string;
  state: ExamSyncState;
  locallyModified: boolean;
  /** The fork has changes its original's author could take over. */
  proposable: boolean;
}

export type ExamResyncKind = 'new' | 'changed' | 'unchanged' | 'removed';

export interface ExamResyncExercise {
  kind: ExamResyncKind;
  sourceExerciseId: string | null;
  ownExerciseId: string | null;
  locallyModified: boolean;
  /** The server's view only; in hybrid mode the browser adds its own scores. */
  graded: boolean;
  /** Removed: the parent removed it, so the update offers to drop it (never a fork's own addition). */
  droppable: boolean;
}

export interface ExamResyncPreview {
  examId: string;
  state: ExamSyncState;
  locallyModified: boolean;
  /** Content fields (snake_case, and `logo`) that differ from the parent. */
  changedFields: string[];
  /** Order, versions, MC blocks or page breaks differ. */
  structureChanged: boolean;
  source: SharedExamDetail | null;
  /** The parent's structure, keyed by its exercise ids. */
  sourceStructure: ExamStructureView | null;
  exercises: ExamResyncExercise[];
}

/** What an update takes; the merge preview gets the same minus fingerprint, keeps and force. */
export interface ExamResyncPick {
  takeExerciseIds: string[];
  /** Hand-merged LaTeX by source exercise id, only for taken exercises whose merge differs from the source. */
  overrides: Record<string, string>;
  fields: string[];
  structure: boolean;
  /** Own exercises the parent removed that leave the fork too. */
  dropExerciseIds: string[];
}

export interface ExamResyncChoice extends ExamResyncPick {
  sourceFingerprint: string;
  keepExerciseIds: string[];
  /** Fork versions that hold submissions (read in the browser, so hybrid mode counts): never dropped. */
  keepVersionIds: string[];
  force?: boolean;
}

/** An exam as a proposal or update would leave it (dry run, issue #251): what its compiled preview prints. */
export interface ExamMergePreviewData {
  detail: SharedExamDetail;
  /** Whose logo prints: `logoId` is an own exam, a shared exam or an exam proposal; `account` prints the viewer's. */
  logoSource: 'own_exam' | 'shared_exam' | 'contribution' | 'account';
  logoId: string;
  /** Exercise id -> exam proposal part id, for exercises whose files come from the proposal. */
  partIds: Map<string, string>;
}

function mapSummary(raw: ApiSchemas['SharedExamSummary']): SharedExamSummary {
  return {
    id: String(raw.id),
    exam: mapApiToExamRecord(raw),
    exerciseCount: Number(raw.exercise_count ?? 0),
    totalPoints: Number(raw.total_points ?? 0),
    versionLabels: Array.isArray(raw.version_labels) ? raw.version_labels.map(String) : [],
    sharedAt: raw.shared_at ?? null,
    sharedByEmail: raw.shared_by_email ?? '',
    network: mapNetwork(raw.network),
  };
}

/** Pure: the detail payload as records the exam compile path takes. */
export function mapSharedExamDetail(raw: ApiSchemas['SharedExamDetail'] | ApiSchemas['ExamMergePreview']): SharedExamDetail {
  return {
    id: String(raw.id),
    exam: mapApiToExamRecord(raw),
    exercises: (raw.exercises ?? []).map(mapApiToExerciseRecord),
    mcGroups: Array.isArray(raw.mc_groups) ? mapRemoteMcGroups(raw.mc_groups) : [],
    // A merge preview carries neither; only a shared exam's detail does.
    sharedByEmail: 'shared_by_email' in raw ? raw.shared_by_email : '',
    fingerprint: 'fingerprint' in raw ? raw.fingerprint : '',
  };
}

/** Pure: a merge preview payload. */
export function mapMergePreview(raw: ApiSchemas['ExamMergePreview']): ExamMergePreviewData {
  return {
    detail: mapSharedExamDetail(raw),
    logoSource: raw.logo_source ?? 'own_exam',
    logoId: String(raw.logo_id ?? raw.id),
    partIds: new Map((raw.exercises ?? []).filter((e) => e.contribution_part_id).map((e) => [String(e.id), String(e.contribution_part_id)])),
  };
}

/** An own exam's structure for the side-by-side outline; `keyOf` renames its exercise ids (a fork's rows to its parent's ids). */
export async function loadExamStructure(examId: string, keyOf?: (id: string) => string): Promise<ExamStructureView> {
  return structureFromExam(await api.get<ExamApi>(`/exams/${examId}`, QUIET), keyOf);
}

/** Every network other accounts share, head first, paged so no answer is unbounded. */
export async function listSharedExams(): Promise<SharedExamSummary[]> {
  const out: SharedExamSummary[] = [];
  const pageSize = 200;
  for (let offset = 0; ; offset += pageSize) {
    const page = await api.get<ApiSchemas['SharedExamSummary'][]>(`/exams/shared?limit=${pageSize}&offset=${offset}`, QUIET);
    out.push(...page.map(mapSummary));
    // Paged by network, and a network has at least one item: fewer items than the page size means the last page.
    if (page.length < pageSize) return out;
  }
}

export async function getSharedExam(examId: string): Promise<SharedExamDetail> {
  return mapSharedExamDetail(await api.get<ApiSchemas['SharedExamDetail']>(`/exams/shared/${examId}`, QUIET));
}

/** The logo a shared exam prints; null when it prints none. */
export async function fetchSharedExamLogo(examId: string): Promise<Uint8Array | null> {
  try {
    return new Uint8Array(await api.getBinary(`/exams/shared/${examId}/logo/file`, QUIET));
  } catch (err: unknown) {
    if (errorStatus(err) === 404) return null;
    throw err;
  }
}

/** Forks a shared exam into the own exams (its exercises become own forks in the library); retention and pseudonym version as for a duplicate. */
export async function copySharedExam(examId: string): Promise<ExamRecord> {
  const raw = await api.post<ExamApi>(`/exams/shared/${examId}/copy`, { retention_until: defaultRetentionUntil(Date.now(), retentionWindow()), ...NEW_EXAM }, QUIET);
  return mapApiToExamRecord(raw);
}

/**
 * Shares (or stops sharing) one own exam; sharing also shares its own exercise groups in the library.
 * @throws ApiError 400 `ERR_EXAM_SHARE_WITHHELD` when exercises without code are in it (see `withheldNames`).
 */
export async function setExamSharing(examId: string, shared: boolean): Promise<{ exam: ExamRecord; libraryGroupsShared: number }> {
  const res = await api.put<ApiSchemas['ExamSharingResult']>(`/exams/${examId}/sharing`, { shared }, QUIET);
  return { exam: mapApiToExamRecord(res.exam), libraryGroupsShared: Number(res.library_groups_shared ?? 0) };
}

/** The exercise names of an `ERR_EXAM_SHARE_WITHHELD` refusal (`detail.exercises`), joined for the notice. */
export function withheldNames(detail: unknown): string {
  const names = (detail as { exercises?: unknown } | null)?.exercises;
  return Array.isArray(names) ? names.map(String).join(', ') : '';
}

/** Shares or stops sharing the chosen own exams; exams with withheld exercise code are skipped and listed. */
export async function bulkExamSharing(examIds: string[], shared: boolean): Promise<{ exams: number; libraryGroupsShared: number; skippedWithheld: string[] }> {
  const res = await api.post<ApiSchemas['ExamBulkSharingResult']>('/exams/sharing/bulk', { exam_ids: examIds, shared }, QUIET);
  return {
    exams: Number(res.exams ?? 0),
    libraryGroupsShared: Number(res.library_groups_shared ?? 0),
    skippedWithheld: (res.skipped_withheld ?? []).map(String),
  };
}

/** Records that the owner answered the share question for this exam. */
export async function markExamShareAsked(examId: string): Promise<void> {
  await api.post(`/exams/${examId}/share-asked`, undefined, QUIET);
}

/** Remembers the answer to the share question on exam creation: null asks, true always shares, false never asks. */
export async function setShareNewExamsDefault(value: boolean | null): Promise<void> {
  await api.put('/exams/sharing/default', { share_new_exams: value }, QUIET);
}

/** Whether each own fork's parent changed since its last sync. */
export async function examSyncStatus(): Promise<ExamSyncStatus[]> {
  const rows = await api.get<ApiSchemas['ExamSyncStatusItem'][]>('/exams/sync-status', QUIET);
  return rows.map((r) => ({
    examId: String(r.exam_id),
    state: r.state,
    locallyModified: r.locally_modified === true,
    proposable: r.proposable === true,
  }));
}

export async function examResyncPreview(examId: string): Promise<ExamResyncPreview> {
  const res = await api.get<ApiSchemas['ExamResyncPreview']>(`/exams/${examId}/resync-preview`, QUIET);
  return {
    examId: String(res.exam_id),
    state: res.state,
    locallyModified: res.locally_modified === true,
    changedFields: (res.changed_fields ?? []).map(String),
    structureChanged: res.structure_changed === true,
    source: res.source ? mapSharedExamDetail(res.source) : null,
    sourceStructure: res.source ? structureFromExam(res.source) : null,
    exercises: (res.exercises ?? []).map((e) => ({
      kind: e.kind,
      sourceExerciseId: e.source_exercise_id ?? null,
      ownExerciseId: e.own_exercise_id ?? null,
      locallyModified: e.locally_modified === true,
      graded: e.graded === true,
      droppable: e.droppable === true,
    })),
  };
}

function resyncPickBody(pick: ExamResyncPick) {
  return {
    take_exercise_ids: pick.takeExerciseIds,
    overrides: Object.fromEntries(Object.entries(pick.overrides).map(([id, latex]) => [id, { latex_body: latex }])),
    fields: pick.fields,
    structure: pick.structure,
    drop_exercise_ids: pick.dropExerciseIds,
  };
}

/** The fork as the update with `pick` would leave it; writes nothing. */
export async function resyncMergePreview(examId: string, pick: ExamResyncPick): Promise<ExamMergePreviewData> {
  return mapMergePreview(await api.post<ApiSchemas['ExamMergePreview']>(`/exams/${examId}/resync/merge-preview`, resyncPickBody(pick), QUIET));
}

/**
 * Brings an own fork up to its parent; graded exercises keep their row, results are never touched.
 * @throws ApiError 409 `ERR_EXAM_SOURCE_CHANGED` (review again) or `ERR_EXAM_LOCALLY_MODIFIED` (retry with `force`).
 */
export async function resyncExam(examId: string, choice: ExamResyncChoice): Promise<ExamRecord> {
  const raw = await api.post<ExamApi>(
    `/exams/${examId}/resync`,
    {
      ...resyncPickBody(choice),
      source_fingerprint: choice.sourceFingerprint,
      keep_exercise_ids: choice.keepExerciseIds,
      keep_version_ids: choice.keepVersionIds,
      force: choice.force ?? false,
    },
    QUIET,
  );
  return mapApiToExamRecord(raw);
}

/** Detaches an own fork from its parent: it becomes an original, its content stays. */
export async function unlinkExam(examId: string): Promise<void> {
  await api.delete(`/exams/${examId}/source`, QUIET);
}
