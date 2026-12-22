import { api } from "#lib/api/client";
import type { ApiSchemas } from "#lib/api/schemas";

/** Key of one variant inside the library list's usage map. */
export function usageKey(groupId: string, variantKey: string): string {
  return `${groupId}\u001f${variantKey}`;
}

export interface ExamUsageEntry {
  id: string;
  title: string;
  datum?: string;
}

/** Exams linking any of the given exercise rows (all versions of one variant). Throws when the server cannot answer: the local mirror is incomplete in server mode, and an empty answer would let a used exercise be deleted (issue #298). */
export async function loadExamUsage(exerciseIds: string[]): Promise<ExamUsageEntry[]> {
  const found = new Map<string, ExamUsageEntry>();
  const usages = await Promise.all(exerciseIds.map((id) => api.get<ApiSchemas['ExerciseUsageResponse']>(`/exercises/${id}/usage`, { silentError: true })));
  for (const u of usages) {
    for (const e of u.exams ?? []) {
      found.set(e.id, { id: e.id, title: e.title, datum: e.datum ?? undefined });
    }
  }
  return [...found.values()];
}
