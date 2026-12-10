import { describe, expect, it } from 'vitest';
import type { GradeEntryRecord, GradeItemRecord, RubricCell } from '../src/lib/db/schema';
import { deletesGrades, inheritWrites, planImpact } from '../src/lib/gradebook/teamRegrade';
import { carryNewGroups, planRows, type SheetPlan } from '../src/lib/gradebook/sheetPlan';
import { memberRowState } from '../src/lib/gradebook/rubrics';

const ids = ['s1', 's2', 's3', 's4', 's5'];
const item = {
  id: 'i1',
  rubric: { gradeId: 'g', content: { grades: [{ id: 'g', sections: [{ id: 'sec', rows: [{ id: 'shared' }, { id: 'own', teamMode: 'individual' }, { id: 'dev' }] }] }] } },
} as unknown as GradeItemRecord;
const items = [item];
const entry = (studentId: string, criteria: Record<string, RubricCell>): GradeEntryRecord => ({ id: `e-${studentId}`, itemId: 'i1', studentId, criteria }) as GradeEntryRecord;
const teamA = { id: 'A', name: 'Gruppe 1', memberIds: ['s1', 's2'] };
const teamB = { id: 'B', name: 'Gruppe 2', memberIds: ['s3'] };
const before: SheetPlan = { teams: [teamA, teamB], schedule: [] };
/** Group A graded: shared row from the team, an individual row and a deviation of s2. */
const entries = [entry('s1', { shared: { value: 3, fromTeam: 'A' }, own: { value: 1 }, dev: { value: 2, fromTeam: 'A' } }), entry('s2', { shared: { value: 3, fromTeam: 'A' }, dev: { value: 0 } })];
const plan = (...teams: { id: string; name: string; memberIds: string[] }[]): SheetPlan => ({ teams, schedule: [] });

describe('grades follow group edits (issue #434)', () => {
  it('clears a leaver and keeps the rest of the group', () => {
    const impact = planImpact(before, plan({ ...teamA, memberIds: ['s1'] }, teamB), ids, items, entries);
    expect(impact.cleared).toEqual([{ studentId: 's2', reason: 'moved', fromTeam: teamA }]);
    expect(impact.dropped).toEqual([]);
    expect(impact.inherit).toEqual([]);
  });

  it('hands a joiner the shared rows of a graded group, never individual rows', () => {
    const after = plan({ ...teamA, memberIds: ['s1', 's2', 's4'] }, teamB);
    const impact = planImpact(before, after, ids, items, entries);
    expect(deletesGrades(impact)).toBe(false);
    expect(impact.inherit.map((i) => i.studentId)).toEqual(['s4']);
    const [w] = inheritWrites(impact, items, entries);
    expect(w.cells).toEqual({ shared: { value: 3, fromTeam: 'A' }, dev: { value: 2, fromTeam: 'A' } });
  });

  it('a mover from a graded group into another graded group loses theirs and takes the new one', () => {
    const graded = [...entries, entry('s3', { shared: { value: 1, fromTeam: 'B' } })];
    const after = plan({ ...teamA, memberIds: ['s1'] }, { ...teamB, memberIds: ['s3', 's2'] });
    const impact = planImpact(before, after, ids, items, graded);
    expect(impact.cleared.map((c) => c.studentId)).toEqual(['s2']);
    expect(inheritWrites(impact, items, graded)).toEqual([{ item, studentId: 's2', teamId: 'B', cells: { shared: { value: 1, fromTeam: 'B' } } }]);
  });

  it('removing a graded group deletes the grading of all its members', () => {
    const impact = planImpact(before, plan(teamB), ids, items, entries);
    expect(impact.dropped).toEqual([teamA]);
    expect(impact.cleared.map((c) => [c.studentId, c.reason])).toEqual([['s1', 'groupGone'], ['s2', 'groupGone']]);
  });

  it('make groups replaces every graded group', () => {
    const impact = planImpact(before, plan({ id: 'X', name: 'Gruppe 1', memberIds: ['s1', 's2'] }), ids, items, entries);
    expect(impact.dropped).toEqual([teamA]);
    expect(impact.cleared.map((c) => c.studentId)).toEqual(['s1', 's2']);
    expect(impact.inherit).toEqual([]);
  });

  it('a graded group whose members are all swapped counts as new', () => {
    const impact = planImpact(before, plan({ ...teamA, memberIds: ['s4', 's5'] }, teamB), ids, items, entries);
    expect(impact.dropped).toEqual([teamA]);
    expect(impact.inherit).toEqual([]);
  });

  it('ungraded edits touch nothing', () => {
    const impact = planImpact(before, plan({ ...teamA, memberIds: ['s1', 's2', 's3'] }), ids, items, []);
    expect(impact).toEqual({ cleared: [], inherit: [], dropped: [] });
  });

  it('carries groups a sign-up added meanwhile onto a pending edit', () => {
    const next = plan({ ...teamA, memberIds: ['s1'] }, teamB);
    const synced: SheetPlan = { teams: [teamA, teamB, { id: 'N', name: 'Gruppe 3', memberIds: ['s4', 's5'] }], schedule: [{ id: 'team:N', teamId: 'N', topic: 'Wind' }] };
    const merged = carryNewGroups(next, before, synced, ids);
    expect(merged.teams.map((t) => [t.id, t.memberIds])).toEqual([['A', ['s1']], ['B', ['s3']], ['N', ['s4', 's5']]]);
    expect(planRows(merged, ids).find((r) => r.team?.id === 'N')?.slot.topic).toBe('Wind');
    expect(carryNewGroups(next, before, before, ids)).toBe(next);
  });
});

describe('member row against the group (regression: a former group\'s copy read as the group\'s)', () => {
  it('counts a copy only for the current group', () => {
    expect(memberRowState({ value: 2, fromTeam: 'A' }, { value: 2, fromTeam: 'A' }, 'A')).toBe('team');
    expect(memberRowState({ value: 2, fromTeam: 'OLD' }, { value: 3, fromTeam: 'A' }, 'A')).toBe('differs');
    expect(memberRowState({ value: 3, fromTeam: 'OLD' }, { value: 3, fromTeam: 'A' }, 'A')).toBe('own');
    expect(memberRowState({ value: 1 }, undefined, 'A')).toBe('own');
  });
});
