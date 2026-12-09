import { describe, expect, it } from 'vitest';
import { addGroup, columnDate, groupNumbers, makeGroups, moveSlot, moveSlotTo, moveStudent, planMembers, planRows, removeGroup, scheduleOrder, setSlot, withTeams, type SheetPlan } from '../src/lib/gradebook/sheetPlan';

const active = ['a', 'b', 'c', 'd', 'e'];
const plan: SheetPlan = {
  teams: [{ id: 'g1', name: 'G1', memberIds: ['a', 'b'] }],
  schedule: [{ id: 'student:c', studentId: 'c', date: '2027-01-12' }, { id: 'team:g1', teamId: 'g1', date: '2027-01-19', topic: 'Klima' }],
};
const ids = (p: SheetPlan) => planRows(p, active).map((r) => r.slot.id);

describe('planRows', () => {
  it('keeps the stored order and appends groups and lone students', () => {
    expect(ids(plan)).toEqual(['student:c', 'team:g1', 'student:d', 'student:e']);
  });
  it('drops slots of students who left or joined a group', () => {
    const p = { ...plan, schedule: [...plan.schedule, { id: 'student:a', studentId: 'a' }, { id: 'student:x', studentId: 'x' }] };
    expect(ids(p)).toEqual(['student:c', 'team:g1', 'student:d', 'student:e']);
  });
});

describe('edits', () => {
  it('moves a student out of a group into a slot right after it, on its date', () => {
    const p = moveStudent(plan, active, 'b', null);
    expect(p.teams[0].memberIds).toEqual(['a']);
    expect(p.schedule[2]).toEqual({ id: 'student:b', studentId: 'b', date: '2027-01-19' });
  });
  it('moves a lone student into a group and drops their slot', () => {
    const p = moveStudent(plan, active, 'c', 'g1');
    expect(p.teams[0].memberIds).toEqual(['a', 'b', 'c']);
    expect(ids(p)).toEqual(['team:g1', 'student:d', 'student:e']);
  });
  it('adds a group before the lone students and removes one into lone slots', () => {
    const added = addGroup(plan, active, 'G2', 'g2');
    expect(ids(added)).toEqual(['team:g2', 'student:c', 'team:g1', 'student:d', 'student:e']);
    const removed = removeGroup(plan, active, 'g1');
    expect(removed.schedule.slice(1, 3)).toEqual([
      { id: 'student:a', studentId: 'a', date: '2027-01-19' },
      { id: 'student:b', studentId: 'b', date: '2027-01-19' },
    ]);
  });
  it('adds a group of one out of a lone slot or another group (#430)', () => {
    const solo = addGroup(plan, active, 'Cem', 'g2', ['c']);
    expect(solo.teams.find((t) => t.id === 'g2')?.memberIds).toEqual(['c']);
    expect(ids(solo)).not.toContain('student:c');
    const moved = addGroup(plan, active, 'Ben', 'g3', ['b']);
    expect(moved.teams.map((t) => t.memberIds)).toEqual([['a'], ['b']]);
  });
  it('numbers each grouped student by their group', () => {
    const p = addGroup(plan, active, 'Cem', 'g2', ['c']);
    expect([...groupNumbers(planRows(p, active))]).toEqual([['c', 1], ['a', 2], ['b', 2]]);
  });
  it('moves slots and sets date, topic and name', () => {
    expect(ids(moveSlot(plan, active, 'student:e', 0))[0]).toBe('student:e');
    expect(ids(moveSlotTo(plan, active, 'student:e', 'student:c'))[0]).toBe('student:e');
    const p = setSlot(plan, active, 'team:g1', { topic: '', name: 'Team Rot', date: '2027-01-20' });
    expect(p.teams[0].name).toBe('Team Rot');
    expect(p.schedule[1]).toEqual({ id: 'team:g1', teamId: 'g1', date: '2027-01-20', topic: undefined });
  });
  it('makes groups of a size; a single one left over joins the last group', () => {
    let n = 0;
    const p = makeGroups(active, 2, (i) => `G${i}`, () => `t${++n}`);
    expect(p.teams.map((t) => t.memberIds)).toEqual([['a', 'b'], ['c', 'd', 'e']]);
  });
  it('replaces the groups and keeps the plan of groups kept by id and of students still alone', () => {
    const p = withTeams(plan, active, [{ id: 'g1', name: 'G1', memberIds: ['d', 'e'] }]);
    expect(planRows(p, active).map((r) => [r.slot.id, r.slot.date])).toEqual([['student:c', '2027-01-12'], ['team:g1', '2027-01-19'], ['student:a', undefined], ['student:b', undefined]]);
  });
  it('drops the solo slot of a student an import puts into a group', () => {
    const p = withTeams(plan, active, [{ id: 'g2', name: 'G2', memberIds: ['c', 'd'] }]);
    expect(ids(p)).toEqual(['team:g2', 'student:a', 'student:b', 'student:e']);
  });
  it('counts only a group\'s members still in the plan', () => {
    const p = { ...plan, teams: [{ id: 'g1', name: 'G1', memberIds: ['a', 'gone', 'b'] }] };
    expect(planMembers(planRows(p, active), p.teams[0])).toEqual(['a', 'b']);
  });
});

describe('order', () => {
  it('sorts by date, undated first, keeping the order of a day', () => {
    const rows = planRows(plan, active);
    expect(scheduleOrder(rows).map((r) => r.slot.id)).toEqual(['student:d', 'student:e', 'student:c', 'team:g1']);
    expect(columnDate(plan.schedule)).toBe('2027-01-12');
  });
  it('moves a slot onto another day, taking its date (#430)', () => {
    const p = moveSlotTo(plan, active, 'team:g1', 'student:c');
    expect(planRows(p, active).map((r) => [r.slot.id, r.slot.date])).toEqual([['team:g1', '2027-01-12'], ['student:c', '2027-01-12'], ['student:d', undefined], ['student:e', undefined]]);
  });
  it('moves a slot within a day without changing its date, and undated stays undated', () => {
    const p = moveSlotTo(plan, active, 'student:e', 'student:d');
    expect(planRows(p, active).slice(2).map((r) => [r.slot.id, r.slot.date])).toEqual([['student:e', undefined], ['student:d', undefined]]);
  });
});
