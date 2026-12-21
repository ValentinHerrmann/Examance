import { describe, expect, it } from 'vitest';
import type { GradeItemRecord, GradingScheme, ParticipationNoteRecord } from '../src/lib/db/schema';
import { changedCells, formatSuggestion, isChanged, suggestionsFor, takeOverMark, takeOverMarks } from '../src/lib/participation/suggestions';

const scheme = {
  scale: 'grades',
  symbols: [
    { symbol: '++', value: 1 },
    { symbol: '-', value: 5 },
  ],
} as unknown as GradingScheme;

const item = (id: string, participation?: GradeItemRecord['participation']): GradeItemRecord => ({ id, courseId: 'c', type: 'oral', participation });
const note = (studentId: string, date: string, symbol: string): ParticipationNoteRecord => ({ id: `${studentId}${date}`, courseId: 'c', studentId, date, symbol });

describe('suggestionsFor', () => {
  it('covers participation items only, per student, within the range', () => {
    const items = [item('a', { from: '2026-09-01', to: '2026-12-31' }), item('b')];
    const notes = [note('s1', '2026-10-01', '++'), note('s1', '2026-10-02', '-'), note('s1', '2027-01-05', '++')];
    const map = suggestionsFor(items, notes, scheme, ['s1', 's2']);
    expect([...map.keys()]).toEqual(['a']);
    expect(map.get('a')?.get('s1')).toMatchObject({ value: 3, count: 2 });
    expect(map.get('a')?.get('s2')).toMatchObject({ value: null, count: 0 });
  });

  it('flags a range below its minimum', () => {
    const map = suggestionsFor([item('a', { from: '2026-09-01', to: '2026-12-31', minEntries: 3 })], [note('s1', '2026-10-01', '++')], scheme, ['s1']);
    expect(map.get('a')?.get('s1')?.belowMin).toBe(true);
  });
});

describe('takeOverMark', () => {
  const base = { count: 3, belowMin: false, points: null };
  it('stores a whole grade, never a decimal (regression)', () => {
    expect(takeOverMark({ ...base, value: 2.346 }, item('a'), scheme)).toEqual({ value: 2, tendency: undefined, takenFrom: 2.346 });
    // An exact half goes to the better grade (#467).
    expect(takeOverMark({ ...base, value: 2.5 }, item('a'), scheme)?.value).toBe(2);
    expect(takeOverMark({ ...base, value: 0.9 }, item('a'), scheme)?.value).toBe(1);
  });

  it('uses tendencies by the 15-point table where the scheme has them', () => {
    const withTendencies = { ...scheme, tendencies: true };
    expect(takeOverMark({ ...base, value: 2.33 }, item('a'), withTendencies)).toMatchObject({ value: 2, tendency: '-' });
    expect(takeOverMark({ ...base, value: 1.7 }, item('a'), withTendencies)).toMatchObject({ value: 2, tendency: '+' });
    expect(takeOverMark({ ...base, value: 2 }, item('a'), withTendencies)).toMatchObject({ value: 2, tendency: undefined });
    expect(takeOverMark({ ...base, value: 0.8 }, item('a'), withTendencies)).toMatchObject({ value: 1, tendency: undefined });
  });

  it('rounds whole points, converts to the item scale and refuses raw points and symbols', () => {
    expect(takeOverMark({ ...base, value: 2.4 }, item('a'), { scale: 'points15' })?.value).toBe(2);
    expect(takeOverMark({ ...base, value: 14 }, { scale: 'grades' }, { scale: 'points15' })?.value).toBe(1);
    expect(takeOverMark({ ...base, value: 2 }, { scale: 'raw' }, scheme)).toBeNull();
    expect(takeOverMark({ ...base, value: 2 }, { scale: 'symbols' }, scheme)).toBeNull();
  });
});

describe('changed grades', () => {
  const suggestion = { value: 2, count: 1, belowMin: false, points: null };

  it('is changed only when a taken-over value differs', () => {
    expect(isChanged({ takenFrom: 2 }, suggestion)).toBe(false);
    expect(isChanged({ takenFrom: 3 }, suggestion)).toBe(true);
    expect(isChanged({ takenFrom: undefined }, suggestion)).toBe(false);
    expect(isChanged(undefined, suggestion)).toBe(false);
  });

  it('lists the out-of-date cells', () => {
    const suggestions = new Map([['a', new Map([['s1', suggestion]])]]);
    const entries = [
      { id: '1', itemId: 'a', studentId: 's1', takenFrom: 3 },
      { id: '2', itemId: 'a', studentId: 's2', takenFrom: 3 },
    ];
    expect([...changedCells(entries, suggestions)]).toEqual(['a|s1']);
  });

  it('formats like the scale', () => {
    expect(formatSuggestion(2.5, { scale: 'grades' })).toBe('2.5');
    expect(formatSuggestion(11, { scale: 'points15' })).toBe('11');
  });
});

describe('takeOverMarks', () => {
  it('skips students below the minimum and without a value', () => {
    const suggestions = new Map([
      ['s1', { value: 2, count: 3, belowMin: false, points: null }],
      ['s2', { value: 1, count: 1, belowMin: true, points: null }],
      ['s3', { value: null, count: 0, belowMin: false, points: null }],
    ]);
    const { marks, skipped } = takeOverMarks({}, scheme, suggestions, ['s1', 's2', 's3', 's4']);
    expect(marks).toEqual([{ studentId: 's1', mark: { value: 2, tendency: undefined, takenFrom: 2 } }]);
    expect(skipped).toBe(3);
  });

  it('never replaces a hand-set grade, but refreshes a taken-over one', () => {
    const suggestions = new Map([
      ['manual', { value: 2, count: 3, belowMin: false, points: null }],
      ['taken', { value: 3, count: 3, belowMin: false, points: null }],
    ]);
    const entries: Record<string, { value?: number; takenFrom?: number }> = { manual: { value: 1 }, taken: { value: 2, takenFrom: 2 } };
    const { marks, skipped } = takeOverMarks({}, scheme, suggestions, ['manual', 'taken'], (id) => entries[id]);
    expect(marks).toEqual([{ studentId: 'taken', mark: { value: 3, tendency: undefined, takenFrom: 3 } }]);
    expect(skipped).toBe(1);
  });

  it('offers no single take-over below the minimum, like take over all (regression)', () => {
    const base = { count: 2, belowMin: false, points: null };
    expect(takeOverMark({ ...base, value: 2.333 }, {}, scheme)).toEqual({ value: 2, tendency: undefined, takenFrom: 2.333 });
    expect(takeOverMark({ ...base, value: 2, belowMin: true }, {}, scheme)).toBeNull();
    expect(takeOverMark({ ...base, value: null }, {}, scheme)).toBeNull();
    expect(takeOverMark({ ...base, value: 2 }, { scale: 'symbols' }, scheme)).toBeNull();
  });
});
