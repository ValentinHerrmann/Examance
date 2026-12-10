/** What a group edit on a sheet use does to its grades (issue #434, docs/dev/criterion_sheets.md "Group edits and grades"). Pure. */
import type { GradeEntryRecord, GradeItemRecord, GradeTeam, RubricCell } from '#lib/db/schema';
import { teamModes, teamValues } from './rubrics';
import type { SheetPlan } from './sheetPlan';
import { teamOf } from './teams';

/** Why a student's grades on the use are deleted: they changed group, or their graded group is gone (removed, replaced or all its members swapped). */
export type ClearReason = 'moved' | 'groupGone';

export interface RegradeImpact {
  /** Students whose every grade on the use is deleted. */
  cleared: { studentId: string; reason: ClearReason; fromTeam?: GradeTeam }[];
  /** Students who take over a graded group's shared rows (individual rows stay empty). */
  inherit: { studentId: string; team: GradeTeam }[];
  /** Graded groups whose grading is deleted as a whole. */
  dropped: GradeTeam[];
}

const onUse = (items: readonly GradeItemRecord[], entries: readonly GradeEntryRecord[]) => {
  const ids = new Set(items.map((i) => i.id));
  return entries.filter((e) => ids.has(e.itemId));
};

/** Students with any grade on the use's items. */
export const gradedStudents = (items: readonly GradeItemRecord[], entries: readonly GradeEntryRecord[]): Set<string> => new Set(onUse(items, entries).map((e) => e.studentId));

/** Whether any of *memberIds* still holds the team's copy on the use. */
function teamGraded(teamId: string, memberIds: ReadonlySet<string>, entries: readonly GradeEntryRecord[]): boolean {
  return entries.some((e) => memberIds.has(e.studentId) && (e.fromTeam === teamId || Object.values(e.criteria ?? {}).some((c) => c.fromTeam === teamId)));
}

/** The grades *after* would delete or hand over, compared with *before*; empty lists when the edit touches no grade. */
export function planImpact(before: SheetPlan, after: SheetPlan, activeIds: readonly string[], items: readonly GradeItemRecord[], allEntries: readonly GradeEntryRecord[]): RegradeImpact {
  const entries = onUse(items, allEntries);
  const active = new Set(activeIds);
  const graded = gradedStudents(items, entries);
  const afterTeams = new Map(after.teams.map((t) => [t.id, t]));
  const dropped = before.teams.filter((team) => {
    const was = new Set(team.memberIds.filter((id) => active.has(id)));
    if (!teamGraded(team.id, was, entries)) return false;
    const now = afterTeams.get(team.id);
    return !now || !now.memberIds.some((id) => was.has(id));
  });
  const droppedIds = new Set(dropped.map((t) => t.id));
  const cleared: RegradeImpact['cleared'] = [];
  const movers = new Set<string>();
  for (const studentId of activeIds) {
    const from = teamOf(before.teams, studentId);
    const to = teamOf(after.teams, studentId);
    const gone = !!from && droppedIds.has(from.id);
    if ((from?.id ?? null) === (to?.id ?? null) && !gone) continue;
    movers.add(studentId);
    if (graded.has(studentId)) cleared.push({ studentId, reason: gone ? 'groupGone' : 'moved', fromTeam: from });
  }
  const inherit: RegradeImpact['inherit'] = [];
  for (const studentId of movers) {
    const team = teamOf(after.teams, studentId);
    if (!team || droppedIds.has(team.id)) continue;
    const stayers = new Set(team.memberIds.filter((id) => active.has(id) && !movers.has(id)));
    if (teamGraded(team.id, stayers, entries)) inherit.push({ studentId, team });
  }
  return { cleared, inherit, dropped };
}

/** Whether the edit deletes any grade (and so needs the teacher's confirmation). */
export const deletesGrades = (impact: RegradeImpact): boolean => impact.cleared.length > 0;

/** The group's shared-row values on *item* for a new member, read from the members who stayed; individual rows are never handed over. */
export function inheritCells(item: GradeItemRecord, team: GradeTeam, stayerIds: readonly string[], entries: readonly GradeEntryRecord[]): Record<string, RubricCell> {
  const modes = teamModes(item.rubric?.content.grades.find((g) => g.id === item.rubric?.gradeId));
  const values = teamValues({ ...team, memberIds: [...stayerIds] }, item.id, entries);
  return Object.fromEntries(Object.entries(values).filter(([rowId]) => modes.get(rowId) !== 'individual'));
}

/** One joiner's inherited cells on one item. */
export interface InheritWrite {
  item: GradeItemRecord;
  studentId: string;
  teamId: string;
  cells: Record<string, RubricCell>;
}

/** The inherited cells of every joiner on every rubric item of the use, read before any grade is deleted. */
export function inheritWrites(impact: RegradeImpact, items: readonly GradeItemRecord[], entries: readonly GradeEntryRecord[]): InheritWrite[] {
  const movers = new Set([...impact.cleared.map((c) => c.studentId), ...impact.inherit.map((i) => i.studentId)]);
  return impact.inherit.flatMap(({ studentId, team }) => {
    const stayers = team.memberIds.filter((id) => !movers.has(id));
    return items
      .filter((item) => item.rubric)
      .map((item) => ({ item, studentId, teamId: team.id, cells: inheritCells(item, team, stayers, entries) }))
      .filter((w) => Object.keys(w.cells).length > 0);
  });
}
