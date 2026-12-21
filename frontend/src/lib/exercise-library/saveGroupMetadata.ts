/** The one save path of a group's metadata (single group dialog and bulk edit, issue #261): the group on the server, which copies it onto every member. */
import type { ExerciseRecord } from '#lib/db/schema';
import type { ExerciseGroup } from '#lib/exercise-library/groupExercises';
import { api } from '#lib/api/client';
import { exerciseRepository } from '#lib/repositories/exerciseRepository';

export interface GroupMetadata {
  name: string;
  topicTag: string;
  grade: string;
  subject: string;
}

const DEFAULT_TOPIC = '_General';

/** API body of a metadata patch: only the given fields; "" clears grade or subject (the server treats null as "leave alone"), an empty topic falls back to the default. */
export function groupMetadataPayload(patch: Partial<GroupMetadata>): Record<string, string> {
  const body: Record<string, string> = {};
  if (patch.name !== undefined) body.name = patch.name.trim();
  if (patch.topicTag !== undefined) body.topic_tag = patch.topicTag.trim() || DEFAULT_TOPIC;
  if (patch.grade !== undefined) body.grade = patch.grade.trim();
  if (patch.subject !== undefined) body.subject = patch.subject.trim();
  return body;
}

/** Writes `patch` onto every member of `group` with one group PATCH, which the server copies onto each member; a group without a server row (`name:` ids) or a refused group PATCH falls back to each member. Only these fields are sent, so a member edited elsewhere keeps its LaTeX (#465). */
export async function saveGroupMetadata(group: ExerciseGroup, patch: Partial<GroupMetadata>): Promise<void> {
  const body = groupMetadataPayload(patch);
  if (group.groupId && !group.groupId.startsWith('name:')) {
    try {
      await api.patch(`/exercises/groups/${group.groupId}`, body);
      return;
    } catch (err) {
      console.warn('Failed to patch group on API, updating individual exercises:', err);
    }
  }
  for (const member of group.allMembers) await exerciseRepository.update(member.ex.id, body); // NOSONAR: per-record fallback
}

export interface GroupFlags {
  isFavorite?: boolean;
  archived?: boolean;
}

/** Library flags of a group (issue #252): only the group row on the server; the next library load carries them to the members. */
export async function saveGroupFlags(group: ExerciseGroup, flags: GroupFlags): Promise<void> {
  if (!group.groupId || group.groupId.startsWith('name:')) return;
  await api.patch(`/exercises/groups/${group.groupId}`, { is_favorite: flags.isFavorite, archived: flags.archived });
}

/** `exercises` with `flags` applied to the members of `groups`, so the list moves the cards before the server answers. */
export function withGroupFlags(exercises: ExerciseRecord[], groups: ExerciseGroup[], flags: GroupFlags): ExerciseRecord[] {
  const ids = new Set(groups.map((g) => g.groupId));
  const now = new Date().toISOString();
  return exercises.map((ex) => {
    if (!ex.exerciseGroupId || !ids.has(ex.exerciseGroupId)) return ex;
    const next = { ...ex };
    if (flags.isFavorite !== undefined) next.groupFavorite = flags.isFavorite;
    if (flags.archived !== undefined) next.groupArchivedAt = flags.archived ? (ex.groupArchivedAt ?? now) : undefined;
    return next;
  });
}
