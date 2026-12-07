// Seating plans (issue #389): tables as connected cells, seats, double seats, the one-day change, resizing and student id remaps.
import { describe, expect, it } from 'vitest';
import type { SeatingPlan } from '../src/lib/db/schema';
import {
  cellKey,
  doubleSeated,
  dropPick,
  effectiveSeats,
  emptySeats,
  keepStudents,
  MAX_GRID,
  mergePlans,
  newPlan,
  parseCell,
  pruneDayChange,
  remapSeats,
  resize,
  stripStudent,
  tablesOf,
  toggleCell,
  usedCells,
  withDayChange,
} from '../src/lib/participation/seating';

const plan = (over: Partial<SeatingPlan> = {}): SeatingPlan => ({ id: 'p', name: 'Room 1', cols: 6, rows: 4, front: 'top', cells: [], seats: {}, ...over });

describe('cells and tables', () => {
  it('reads and writes cell keys', () => {
    expect(cellKey(3, 1)).toBe('3,1');
    expect(parseCell('3,1')).toEqual({ c: 3, r: 1 });
    expect(parseCell('x')).toBeNull();
    expect(parseCell('-1,2')).toBeNull();
  });

  it('joins touching cells into one table over four neighbours, never diagonally', () => {
    const tables = tablesOf(['1,0', '0,0', '0,1', '3,0', '4,1', '4,0', '2,2']);
    expect(tables).toEqual([['0,0', '1,0', '0,1'], ['3,0', '4,0', '4,1'], ['2,2']]);
    expect(tablesOf(['0,0', '1,1'])).toEqual([['0,0'], ['1,1']]);
    expect(tablesOf([])).toEqual([]);
  });

  it('toggles cells inside the grid only, and a cell switched off frees its seat, also for today', () => {
    let p = toggleCell(plan(), '1,1');
    expect(p.cells).toEqual(['1,1']);
    expect(toggleCell(p, '9,9')).toBe(p);
    p = withDayChange({ ...p, seats: { ...p.seats, '1,1': 's1' } }, '2026-12-06', { '1,1': 's2' });
    p = toggleCell(p, '1,1');
    expect(p.cells).toEqual([]);
    expect(p.seats).toEqual({});
    expect(p.dayChange?.seats).toEqual({});
  });
});

describe('seats', () => {
  it('swaps a student picked from a seat with the occupant, and moves onto an empty seat', () => {
    const seats = { '0,0': 's1', '1,0': 's2' };
    expect(dropPick(seats, '1,0', { id: 's1', from: '0,0' })).toEqual({ seats: { '0,0': 's2', '1,0': 's1' }, pick: null });
    expect(dropPick(seats, '2,0', { id: 's1', from: '0,0' })).toEqual({ seats: { '1,0': 's2', '2,0': 's1' }, pick: null });
    expect(dropPick(seats, '0,0', { id: 's1', from: '0,0' })).toEqual({ seats, pick: null });
  });

  it('makes the occupant the next pick when a student from the list takes a taken seat', () => {
    expect(dropPick({ '0,0': 's1' }, '0,0', { id: 's3', from: null })).toEqual({ seats: { '0,0': 's3' }, pick: { id: 's1', from: null } });
    expect(dropPick({}, '0,0', { id: 's3', from: null })).toEqual({ seats: { '0,0': 's3' }, pick: null });
  });

  it('finds students seated at two places', () => {
    expect(doubleSeated({ '0,0': 's1', '1,0': 's2', '2,0': 's1' })).toEqual(new Set(['s1']));
    expect(doubleSeated({})).toEqual(new Set());
  });

  it('applies a day change only on its own day and drops it on another day', () => {
    const p = withDayChange(plan({ seats: { '0,0': 's1' } }), '2026-12-06', { '0,0': 's2' });
    expect(effectiveSeats(p, '2026-12-06')).toEqual({ '0,0': 's2' });
    expect(effectiveSeats(p, '2026-12-07')).toEqual({ '0,0': 's1' });
    expect(pruneDayChange(p, '2026-12-06')).toBe(p);
    expect(pruneDayChange(p, '2026-12-07').dayChange).toBeUndefined();
  });
});

describe('plans', () => {
  it('resizes within bounds and drops cells and seats outside', () => {
    const p = withDayChange(plan({ cells: ['0,0', '5,3'], seats: { '0,0': 's1', '5,3': 's2' } }), '2026-12-06', { '5,3': 's1' });
    const small = resize(p, 3, 2);
    expect(small).toMatchObject({ cols: 3, rows: 2, cells: ['0,0'], seats: { '0,0': 's1' } });
    expect(small.dayChange?.seats).toEqual({});
    expect(resize(p, 99, 0)).toMatchObject({ cols: MAX_GRID, rows: 1 });
  });

  it('creates an empty plan with the board at the top', () => {
    const p = newPlan('Lab', 8, 5);
    expect(p).toMatchObject({ name: 'Lab', cols: 8, rows: 5, front: 'top', cells: [], seats: {} });
    expect(p.id).toBeTruthy();
  });

  it('remaps student ids and drops seats of students that did not arrive', () => {
    const plans = [withDayChange(plan({ seats: { '0,0': 'old1', '1,0': 'old2' } }), '2026-12-06', { '0,0': 'old2' })];
    const [moved] = remapSeats(plans, new Map([['old1', 'new1']]));
    expect(moved.seats).toEqual({ '0,0': 'new1' });
    expect(moved.dayChange?.seats).toEqual({});
    expect(remapSeats(undefined, new Map())).toEqual([]);
  });

  it('strips one student from every seat and day change', () => {
    const plans = [withDayChange(plan({ seats: { '0,0': 's1', '1,0': 's2' } }), '2026-12-06', { '1,0': 's1' })];
    const [stripped] = stripStudent(plans, 's1');
    expect(stripped.seats).toEqual({ '1,0': 's2' });
    expect(stripped.dayChange?.seats).toEqual({});
  });

  it('empties seats and day changes for a rollover', () => {
    const [empty] = emptySeats([withDayChange(plan({ cells: ['0,0'], seats: { '0,0': 's1' } }), '2026-12-06', { '0,0': 's1' })]);
    expect(empty).toEqual(plan({ cells: ['0,0'] }));
  });
});

describe('usedCells', () => {
  // A plan without tables once left the page scrolling over invisible rows.
  it('is empty without tables', () => {
    expect(usedCells(plan({ cells: [] }))).toEqual({ cols: 0, cells: [] });
  });

  it('keeps only the bounding box of the tables, inner gaps included', () => {
    const used = usedCells(plan({ cols: 6, rows: 5, cells: ['1,1', '3,2'] }));
    expect(used.cols).toBe(3);
    expect(used.cells.map(({ c, r }) => cellKey(c, r))).toEqual(['1,1', '2,1', '3,1', '1,2', '2,2', '3,2']);
  });
});

describe('students who left and stale saves', () => {
  it('drops the seats of students no longer in the course, day change included', () => {
    const p = plan({ seats: { '0,0': 'a', '1,0': 'gone' }, dayChange: { date: '2027-01-01', seats: { '0,0': 'gone' } } });
    const [kept] = keepStudents([p], new Set(['a']));
    expect(kept.seats).toEqual({ '0,0': 'a' });
    expect(kept.dayChange?.seats).toEqual({});
  });

  it('keeps plans changed elsewhere and applies only the editor\'s own changes', () => {
    const opened = [plan({ id: 'x', name: 'X' }), plan({ id: 'y', name: 'Y' }), plan({ id: 'z', name: 'Z' })];
    const stored = [plan({ id: 'x', name: 'X elsewhere' }), plan({ id: 'y', name: 'Y' }), plan({ id: 'z', name: 'Z' })];
    const local = [opened[0], plan({ id: 'y', name: 'Y edited' }), plan({ id: 'n', name: 'New' })];
    const merged = mergePlans(stored, local, opened);
    expect(merged.map((p) => [p.id, p.name])).toEqual([['x', 'X elsewhere'], ['y', 'Y edited'], ['n', 'New']]);
  });
});
