/** Server trash (`/trash`, issue #125). */
import { api } from '#lib/api/client';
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

export function listServerTrash(): Promise<ServerTrashList> {
  return api.get<ServerTrashList>('/trash', { silentError: true });
}

export function restoreServerGroup(groupId: string): Promise<RestoreResult> {
  return api.post<RestoreResult>(`/trash/${groupId}/restore`, undefined, { silentError: true });
}

export function purgeServerGroup(groupId: string): Promise<void> {
  return api.delete<void>(`/trash/${groupId}`, { silentError: true });
}
