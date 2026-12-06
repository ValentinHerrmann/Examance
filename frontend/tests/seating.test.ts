// Seating plans (issue #389): tables as connected cells, seats, double seats, the one-day change, resizing and student id remaps.
import { describe, expect, it } from 'vitest';
import type { SeatingPlan } from '../src/lib/db/schema';
import {
  assign,
  cellKey,
  doubleSeated,
  effectiveSeats,
  emptySeats,
  MAX_GRID,
  newPlan,
  parseCell,
  pruneDayChange,
  remapSeats,
  resize,
  stripStudent,
  tablesOf,
  toggleCell,
  unassign,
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
    p = withDayChange(assign(p, '1,1', 's1'), '2026-12-06', { '1,1': 's2' });
    p = toggleCell(p, '1,1');
    expect(p.cells).toEqual([]);
    expect(p.seats).toEqual({});
    expect(p.dayChange?.seats).toEqual({});
  });
});

describe('seats', () => {
  it('seats one student per cell, only on toggled cells, and empties a cell', () => {
    const p = plan({ cells: ['0,0', '1,0'] });
    expect(assign(p, '5,3', 's1')).toBe(p);
    const seated = assign(assign(p, '0,0', 's1'), '0,0', 's2');
    expect(seated.seats).toEqual({ '0,0': 's2' });
    expect(unassign(seated, '0,0').seats).toEqual({});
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
