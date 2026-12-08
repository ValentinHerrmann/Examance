// The grade table's shared row model: year columns by date with term starts, headline averages, open averages blocks and sorting.
import { describe, expect, it } from 'vitest';
import type { GradeItemRecord } from '../src/lib/db/schema';
import type { StudentAverages } from '../src/lib/gradebook/averages';
import { YEAR, changedReport, columnWidths, defaultOpen, headlineAverage, nextSort, parseOpen, termRuns, yearColumns } from '../src/lib/gradebook/gradebookView';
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

describe('defaultOpen', () => {
  it('opens nothing where the year average stands in for the terms', () => {
    expect(defaultOpen(sek1, [{ terms: new Map([[sek1.terms[0].id, avg(2)]]) }])).toEqual(new Set());
  });
  it('opens the latest term anyone has an average in, else nothing', () => {
    const [h1, h2] = oberstufe.terms;
    expect(defaultOpen(oberstufe, [{ terms: new Map([[h1.id, avg(11)], [h2.id, avg(null)]]) }, { terms: new Map([[h1.id, avg(null)], [h2.id, avg(8)]]) }])).toEqual(new Set([h2.id]));
    expect(defaultOpen(oberstufe, [{ terms: new Map([[h1.id, avg(11)]]) }])).toEqual(new Set([h1.id]));
    expect(defaultOpen(oberstufe, [])).toEqual(new Set());
  });
});

describe('four half-years (issue #408)', () => {
  it('heads with the latest half-year that has a value, the 2nd school year included', () => {
    const [h1, , h3, h4] = oberstufe.terms;
    expect(headlineAverage(oberstufe, new Map([[h1.id, avg(11)], [h3.id, avg(7)], [h4.id, avg(null)]]), null)).toEqual({ value: 7, termId: h3.id });
    expect(defaultOpen(oberstufe, [{ terms: new Map([[h1.id, avg(11)], [h3.id, avg(7)]]) }])).toEqual(new Set([h3.id]));
  });
  it('places exams of the second school year by the course start year', () => {
    const cols = yearColumns(oberstufe, [item('a', '2025-10-01', { termId: undefined }), item('b', '2026-10-01', { termId: undefined })], 2025);
    expect(cols.map((c) => c.termId)).toEqual(['h1', 'h3']);
    expect(cols.map((c) => c.termStart)).toEqual([false, true]);
  });
});

describe('parseOpen', () => {
  it('reads a stored list of block ids and ignores anything else', () => {
    expect(parseOpen('["h1","year"]')).toEqual(new Set(['h1', 'year']));
    expect(parseOpen(null)).toBeNull();
    expect(parseOpen('{')).toBeNull();
    expect(parseOpen('[1]')).toBeNull();
  });
});

describe('nextSort', () => {
  it('cycles best, worst, none', () => {
    expect(nextSort(null, 'overall')).toEqual({ key: 'overall', dir: 'best' });
    expect(nextSort({ key: 'overall', dir: 'best' }, 'overall')).toEqual({ key: 'overall', dir: 'worst' });
    expect(nextSort({ key: 'overall', dir: 'worst' }, 'overall')).toBeNull();
  });
});

describe('columnWidths', () => {
  const one = { ...sek1, categories: sek1.categories.slice(0, 1), yearAverage: true };
  const [h1, h2] = one.terms;
  it('widens a lone Ø column so the term name fits', () => {
    const widths = columnWidths(one, new Set([h1.id, h2.id]), 2);
    expect(widths).toEqual([12, null, null, 5, 4.5, 7.5, 7.5]);
  });
  it('gives the open year its Ø, report grade and the development', () => {
    expect(columnWidths(one, new Set([YEAR]), 0)).toEqual([12, 2, 2, 5, 4.5, 7]);
  });
});

describe('changedReport', () => {
  const final = item('final', '2027-07-01', { type: 'final' });
  const entry = (value: number) => ({ id: 'e', itemId: 'final', studentId: 's', value });
  it('is null without an entry or when the entry matches the suggestion', () => {
    expect(changedReport(undefined, final, sek1, 2.4)).toBeNull();
    expect(changedReport(entry(2), final, sek1, 2.4)).toBeNull();
  });
  it('is the entered grade when it differs from the suggestion', () => {
    expect(changedReport(entry(3), final, sek1, 2.4)).toBe('3');
  });
  it('counts a tendency as a change', () => {
    expect(changedReport({ ...entry(2), tendency: '-' as const }, final, { ...sek1, tendencies: true }, 2.4)).toBe('2-');
  });
});
