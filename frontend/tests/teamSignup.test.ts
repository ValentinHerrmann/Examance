import { describe, expect, it } from 'vitest';
import { applyTeams, claimDiff, freeStudentIds, sanitizeHeader, sanitizeTeam } from '../src/lib/gradebook/teamSignup';
import { planRows, type SheetPlan } from '../src/lib/gradebook/sheetPlan';

const h = (c: string) => c.repeat(64);
const ids = ['s1', 's2', 's3', 's4'];
const studentOf = new Map([
  [h('a'), 's1'],
  [h('b'), 's2'],
  [h('c'), 's3'],
  [h('d'), 's4'],
]);
const nameOf = (n: number) => `Gruppe ${n}`;

describe('team sign-up (issue #434)', () => {
  it('adds a team as a group with topic and note', () => {
    const empty: SheetPlan = { teams: [], schedule: [] };
    const { plan, added, skipped } = applyTeams(empty, ids, [{ members: [h('a'), h('b')], topic: 'Wind', note: 'repo' }], studentOf, nameOf);
    expect(added).toEqual([{ name: 'Gruppe 1', memberIds: ['s1', 's2'] }]);
    expect(skipped).toBe(0);
    expect(plan.teams).toHaveLength(1);
    expect(plan.teams[0]).toMatchObject({ name: 'Gruppe 1', memberIds: ['s1', 's2'] });
    const row = planRows(plan, ids).find((r) => r.team);
    expect(row?.slot).toMatchObject({ topic: 'Wind', note: 'repo' });
    expect(freeStudentIds(plan, ids)).toEqual(['s3', 's4']);
  });

  it('never moves a student the teacher has grouped meanwhile', () => {
    const grouped: SheetPlan = { teams: [{ id: 't', name: 'Gruppe 1', memberIds: ['s1'] }], schedule: [] };
    const { plan, added, skipped } = applyTeams(grouped, ids, [{ members: [h('a')] }, { members: [h('a'), h('c')] }], studentOf, nameOf);
    expect(added).toEqual([{ name: 'Gruppe 2', memberIds: ['s3'] }]);
    expect(skipped).toBe(1);
    expect(plan.teams.find((t) => t.id === 't')?.memberIds).toEqual(['s1']);
    expect(plan.teams.at(-1)).toMatchObject({ name: 'Gruppe 2', memberIds: ['s3'] });
  });

  it('keeps graded students off the link and out of submitted teams', () => {
    const empty: SheetPlan = { teams: [], schedule: [] };
    const graded = new Set(['s2']);
    expect(freeStudentIds(empty, ids, graded)).toEqual(['s1', 's3', 's4']);
    const { plan, added, graded: left } = applyTeams(empty, ids, [{ members: [h('a'), h('b')] }, { members: [h('b')] }], studentOf, nameOf, graded);
    expect(added).toHaveLength(1);
    expect(left).toBe(2);
    expect(plan.teams[0].memberIds).toEqual(['s1']);
  });

  it('diffs claims against the server list', () => {
    expect(claimDiff([h('a'), h('b')], [h('b'), h('c')])).toEqual({ add: [h('c')], remove: [h('a')] });
  });

  it('drops malformed student input', () => {
    expect(sanitizeTeam({ members: ['x', h('a'), h('a')], topic: ' T ', note: 3 })).toEqual({ members: [h('a')], topic: 'T', note: undefined });
    expect(sanitizeTeam({ members: [] })).toBeNull();
    expect(sanitizeHeader({ v: 2 })).toBeNull();
    expect(sanitizeHeader({ v: 1, students: [{ h: h('a'), name: 'Anna' }, { h: 'bad', name: 'X' }], minSize: 3, maxSize: 2 })).toMatchObject({ students: [{ h: h('a'), name: 'Anna' }], minSize: 3, maxSize: 3 });
  });
});
