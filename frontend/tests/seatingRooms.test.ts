// Rooms of the seating plans: matching old plans to a room, where a room is used, and who loses a table when its tables change.
import { describe, expect, it } from 'vitest';
import type { CourseRecord, SeatingPlan } from '../src/lib/db/schema';
import { lostSeats, matchRoom, newRoom, roomUsage, type Room } from '../src/lib/participation/rooms';

const plan = (over: Partial<SeatingPlan> = {}): SeatingPlan => ({ id: 'p', name: 'Plan', cols: 3, rows: 2, front: 'top', cells: ['0,0', '1,0'], seats: {}, ...over });
const course = (id: string, seatingPlans: SeatingPlan[]): CourseRecord => ({ id, title: id, seatingPlans });
const room: Room = { id: 'r1', name: '101', cols: 3, rows: 2, front: 'top', cells: ['1,0', '0,0'] };

describe('rooms', () => {
  it('matches a plan to a room with the same tables only', () => {
    expect(matchRoom(plan(), [newRoom('Empty'), room])).toBe(room);
    expect(matchRoom(plan({ front: 'bottom' }), [room])).toBeUndefined();
  });

  it('lists the courses and plans that use a room', () => {
    const a = course('a', [plan({ id: 'p1', roomId: 'r1' }), plan({ id: 'p2', roomId: 'r2' })]);
    const b = course('b', [plan({ id: 'p3', roomId: 'r2' })]);
    const usage = roomUsage([a, b, course('c', [])], 'r1');
    expect(usage.map((u) => [u.course.id, u.plans.map((p) => p.id)])).toEqual([['a', ['p1']]]);
  });

  it('finds students who lose their table, also through today\'s change, once per course', () => {
    const a = course('a', [
      { ...plan({ roomId: 'r1', seats: { '0,0': 's1', '1,0': 's2' } }), dayChange: { date: '2026-12-08', seats: { '1,0': 's3' } } },
      plan({ id: 'p2', roomId: 'r1', seats: { '1,0': 's2' } }),
    ]);
    const b = course('b', [plan({ roomId: 'r1', seats: { '0,0': 's9' } })]);
    const other = course('c', [plan({ roomId: 'r2', seats: { '1,0': 's7' } })]);
    expect(lostSeats([a, b, other], 'r1', ['0,0']).map((l) => [l.course.id, l.studentIds])).toEqual([['a', ['s2', 's3']]]);
    expect(lostSeats([a], 'r1', ['0,0', '1,0'])).toEqual([]);
  });

  it('does not count again a seat at a table the room already dropped', () => {
    const stale = course('a', [plan({ roomId: 'r1', cells: ['0,0', '1,0'], seats: { '0,0': 's1', '1,0': 's2' } })]);
    const current = { ...room, cells: ['0,0', '2,0'] };
    expect(lostSeats([stale], 'r1', ['0,0', '2,0'], current)).toEqual([]);
    expect(lostSeats([stale], 'r1', ['2,0'], current).map((l) => l.studentIds)).toEqual([['s1']]);
  });
});
