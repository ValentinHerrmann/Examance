// The grade table's shared row model: year columns by date with term starts, headline averages and sorting.
import { describe, expect, it } from 'vitest';
import type { GradeItemRecord } from '../src/lib/db/schema';
import type { StudentAverages } from '../src/lib/gradebook/averages';
import { headlineAverage, nextSort, termRuns, yearColumns } from '../src/lib/gradebook/gradebookView';
import { schemeFromTemplate } from '../src/lib/gradebook/schemes';

const label = (k: string) => k;
const sek1 = schemeFromTemplate('bavaria_sek1', label);
const oberstufe = schemeFromTemplate('bavaria_oberstufe', label);
const item = (id: string, date: string, extra: Partial<GradeItemRecord> = {}): GradeItemRecord => ({ id, courseId: 'c', type: 'oral', title: id, date, ...extra });
const avg = (overall: number | null): StudentAverages => ({ categories: new Map(), overall });

describe('yearColumns', () => {
  const items = [item('spring', '2027-03-01'), item('b', '2026-10-01'), item('a', '2026-10-01'), item('final', '2026-12-01', { type: 'final' }), item('dec', '2026-12-01')];
  it('orders by date, then title, leaves report grades out and marks where a term starts', () => {
    const cols = yearColumns(sek1, items);
    expect(cols.map((c) => c.item.id)).toEqual(['a', 'b', 'dec', 'spring']);
    expect(cols.map((c) => c.termStart)).toEqual([false, false, false, true]);
    expect(termRuns(cols).map((r) => r.span)).toEqual([3, 1]);
  });
});

describe('headlineAverage', () => {
  it('is the year average where the scheme has one', () => {
    expect(headlineAverage(sek1, new Map([[sek1.terms[0].id, avg(2)]]), 2.5)).toEqual({ value: 2.5, termId: null });
  });
  it('falls back to the latest term with a value', () => {
    const [h1, h2] = oberstufe.terms;
    expect(headlineAverage(oberstufe, new Map([[h1.id, avg(11)], [h2.id, avg(null)]]), null)).toEqual({ value: 11, termId: h1.id });
    expect(headlineAverage(oberstufe, new Map([[h1.id, avg(11)], [h2.id, avg(9)]]), null)).toEqual({ value: 9, termId: h2.id });
  });
});

describe('nextSort', () => {
  it('cycles best, worst, none', () => {
    expect(nextSort(null, 'overall')).toEqual({ key: 'overall', dir: 'best' });
    expect(nextSort({ key: 'overall', dir: 'best' }, 'overall')).toEqual({ key: 'overall', dir: 'worst' });
    expect(nextSort({ key: 'overall', dir: 'worst' }, 'overall')).toBeNull();
  });
});
