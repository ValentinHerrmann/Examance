/** Team grades (issue #375): a team's grade is copied to its members; a member's own change stays theirs. Pure. */
import type { GradeEntryRecord, GradeItemRecord, GradeTeam } from '#lib/db/schema';

/** The members a team mark reaches: those without a grade and those still holding the team's copy; members with their own grade, and members not in *memberIds* (left the course, deleted), are left alone. */
export function teamTargets(
  team: GradeTeam,
  itemId: string,
  existing: readonly GradeEntryRecord[],
  memberIds: readonly string[] = team.memberIds
): { studentId: string; current: GradeEntryRecord | undefined }[] {
  const byStudent = new Map(existing.filter((e) => e.itemId === itemId).map((e) => [e.studentId, e]));
  const reachable = new Set(memberIds);
  return team.memberIds
    .filter((studentId) => reachable.has(studentId))
    .map((studentId) => ({ studentId, current: byStudent.get(studentId) }))
    .filter(({ current }) => !current || current.fromTeam === team.id);
}

/** Whether a mark holds a grade; the picker's "✕" sends an empty one. */
export const markIsEmpty = (mark: Pick<GradeEntryRecord, 'value' | 'symbol'>): boolean => mark.value === undefined && !mark.symbol;

/** The entries to write when a team gets *mark* (see `teamTargets`); an empty mark writes nothing, it removes the copies instead (`MarkWriter.markTeam`). */
export function teamEntries(
  team: GradeTeam,
  itemId: string,
  mark: Pick<GradeEntryRecord, 'value' | 'symbol' | 'tendency'>,
  existing: readonly GradeEntryRecord[],
  newId: () => string = () => crypto.randomUUID(),
  memberIds: readonly string[] = team.memberIds
): GradeEntryRecord[] {
  if (markIsEmpty(mark)) return [];
  return teamTargets(team, itemId, existing, memberIds).map(({ studentId, current }) => ({
    ...(current ?? { id: newId(), itemId, studentId }),
    value: mark.value,
    symbol: mark.symbol,
    tendency: mark.tendency,
    fromTeam: team.id,
  }));
}

/** The team of a student on an item, if any. */
export const teamOf = (teams: readonly GradeTeam[] | undefined, studentId: string): GradeTeam | undefined => teams?.find((t) => t.memberIds.includes(studentId));

/** Every student an item's teams and exam-row picks hold. */
export const studentsInTeams = (item: GradeItemRecord): Set<string> => new Set([...(item.teams ?? []).flatMap((t) => t.memberIds), ...Object.keys(item.examRowPicks ?? {})]);

/** The item without *studentId* in any team or exam-row pick (GDPR erasure), or null when nothing holds them. */
export function withoutTeamMember(item: GradeItemRecord, studentId: string): GradeItemRecord | null {
  const inTeam = !!item.teams?.some((t) => t.memberIds.includes(studentId));
  const picked = !!item.examRowPicks && studentId in item.examRowPicks;
  if (item.decryptFailed || (!inTeam && !picked)) return null;
  const picks = Object.fromEntries(Object.entries(item.examRowPicks ?? {}).filter(([sid]) => sid !== studentId));
  return {
    ...item,
    teams: item.teams?.map((t) => ({ ...t, memberIds: t.memberIds.filter((id) => id !== studentId) })),
    examRowPicks: Object.keys(picks).length ? picks : undefined,
  };
}
