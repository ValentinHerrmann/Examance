/** Server trash (`/trash`, issue #125). */
import { api } from '#lib/api/client';
import type { ApiSchemas } from '#lib/api/schemas';
import type { StudentWire } from '#lib/repositories/resultMapping';

/** The label fields the Trash page reads (free JSON in the API); which ones are set depends on the entry's kind (`trash_scope.capture` calls in the backend). */
export interface ServerTrashLabel extends Partial<StudentWire> {
  exam_title?: string | null;
  course_title?: string;
  exercise_name?: string | null;
  sheet_name?: string;
  filename?: string;
  /** The sealed roster student (`student_label`): the three come together. */
  student_id?: string;
  payload_ciphertext_b64?: string;
  payload_iv_b64?: string;
  counts?: Record<string, number>;
}

export interface ServerTrashEntry {
  id: string;
  kind: string;
  label: ServerTrashLabel;
  deleted_at: string;
  purge_after: string;
}

export interface ServerTrashGroup {
  group_id: string;
  deleted_at: string;
  purge_after: string;
  entries: ServerTrashEntry[];
}

export interface ServerTrashList {
  grace_days: number;
  groups: ServerTrashGroup[];
}

export interface RestoreSkip {
  table: string;
  id: string | null;
  reason: string;
}

export interface RestoreResult {
  restored: Record<string, number>;
  skipped: RestoreSkip[];
}

/** One line of the restore report: equal skips together, an exam always on its own with its id. */
export interface SkipLine {
  table: string;
  reason: string;
  count: number;
  examId?: string;
}

export function skipLines(skipped: RestoreSkip[]): SkipLine[] {
  const lines = new Map<string, SkipLine>();
  for (const { table, id, reason } of skipped) {
    const examId = table === 'exams' ? (id ?? undefined) : undefined;
    const key = JSON.stringify([table, reason, examId]);
    const line = lines.get(key);
    if (line) line.count += 1;
    else lines.set(key, { table, reason, count: 1, ...(examId ? { examId } : {}) });
  }
  return [...lines.values()];
}

export function listServerTrash(): Promise<ServerTrashList> {
  return api.get<ServerTrashList>('/trash', { silentError: true });
}

/** Ids of the server entries that hold grading results or course data, for the takeover into this browser. */
export const listServerTrashResults = () => api.get<string[]>('/trash/results', { silentError: true });

/** One entry's results, sealed, as the live endpoints return them. */
export const getServerTrashResults = (entryId: string) => api.get<ApiSchemas['TrashResultsOut']>(`/trash/results/${entryId}`, { silentError: true });

export const trashScanPath = (entryId: string, submissionId: string) => `/trash/results/${entryId}/scans/${submissionId}`;

export function restoreServerGroup(groupId: string): Promise<RestoreResult> {
  return api.post<RestoreResult>(`/trash/${groupId}/restore`, undefined, { silentError: true });
}

export function purgeServerGroup(groupId: string): Promise<void> {
  return api.delete<void>(`/trash/${groupId}`, { silentError: true });
}
