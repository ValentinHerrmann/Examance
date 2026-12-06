/** Team grades (issue #375): a team's grade is copied to its members; a member's own change stays theirs. Pure. */
import type { GradeEntryRecord, GradeTeam } from '#lib/db/schema';

/** The entries to write when a team gets *mark*: new ones for members without a grade, updates for members still holding the team's copy; members with their own grade are left alone. */
export function teamEntries(
  team: GradeTeam,
  itemId: string,
  mark: Pick<GradeEntryRecord, 'value' | 'symbol' | 'tendency'>,
  existing: readonly GradeEntryRecord[],
  newId: () => string = () => crypto.randomUUID()
): GradeEntryRecord[] {
  const byStudent = new Map(existing.filter((e) => e.itemId === itemId).map((e) => [e.studentId, e]));
  return team.memberIds.flatMap((studentId) => {
    const current = byStudent.get(studentId);
    if (current && current.fromTeam !== team.id) return [];
    return [{ ...(current ?? { id: newId(), itemId, studentId }), value: mark.value, symbol: mark.symbol, tendency: mark.tendency, fromTeam: team.id }];
  });
}

/** The team of a student on an item, if any. */
export const teamOf = (teams: readonly GradeTeam[] | undefined, studentId: string): GradeTeam | undefined => teams?.find((t) => t.memberIds.includes(studentId));
