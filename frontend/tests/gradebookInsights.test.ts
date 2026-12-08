// Gradebook visualisation: orientation, trends, distributions, missing marks, risk, quartiles and sorting.
import { describe, expect, it } from 'vitest';
import type { GradeItemRecord } from '../src/lib/db/schema';
import { atRisk, better, classSeries, distribution, mostlyFilled, quartileOf, riskThresholdOf, sortRows, studentSeries, termStarts, trendOf } from '../src/lib/gradebook/insights';
import { schemeFromTemplate, withScale } from '../src/lib/gradebook/schemes';

const label = (k: string) => k;
const sek1 = schemeFromTemplate('bavaria_sek1', label);
const oberstufe = schemeFromTemplate('bavaria_oberstufe', label);
const item = (id: string, date: string): GradeItemRecord => ({ id, courseId: 'c', type: 'oral', title: id, date });

describe('orientation', () => {
  it('reads lower grades and higher points as better', () => {
    expect(better(1, 2, 'grades')).toBe(true);
    expect(better(12, 9, 'points15')).toBe(true);
    expect(better(9, 12, 'points15')).toBe(false);
  });
});

describe('trendOf', () => {
  it('needs four values', () => {
    expect(trendOf([3, 2, 1], 'grades')).toBeNull();
  });
  it('compares the latest three with the earlier ones, up = better', () => {
    expect(trendOf([4, 2, 2, 2], 'grades')?.direction).toBe('up');
    expect(trendOf([2, 4, 4, 4], 'grades')?.direction).toBe('down');
    expect(trendOf([3, 3.2, 2.8, 3.3], 'grades')?.direction).toBe('flat');
    expect(trendOf([5, 10, 10, 10], 'points15')?.direction).toBe('up');
    expect(trendOf([10, 11, 11, 11], 'points15')?.direction).toBe('flat');
  });
});

describe('distribution', () => {
  it('counts values per grade step on both scales', () => {
    expect(distribution([1, 1.4, 2.6, null, 6], 'grades')).toEqual([2, 0, 1, 0, 0, 1]);
    expect(distribution([15, 11, 0], 'points15')).toEqual([1, 1, 0, 0, 0, 1]);
  });
});

describe('mostlyFilled', () => {
  const values: Record<string, number> = { a: 2, b: 3 };
  const valueOf = (_: string, sid: string) => values[sid] ?? null;
  it('marks an item as filled from half of the class on', () => {
    expect(mostlyFilled('x', ['a', 'b', 'c', 'd'], valueOf)).toBe(true);
    expect(mostlyFilled('x', ['a', 'c', 'd'], valueOf)).toBe(false);
    expect(mostlyFilled('x', [], valueOf)).toBe(false);
  });
});

describe('risk', () => {
  it('defaults to 4.5 on grades and below 5 points', () => {
    expect(riskThresholdOf(sek1)).toBe(4.5);
    expect(riskThresholdOf(oberstufe)).toBe(5);
    expect(atRisk(4.5, sek1)).toBe(true);
    expect(atRisk(4.49, sek1)).toBe(false);
    expect(atRisk(5, oberstufe)).toBe(false);
    expect(atRisk(4.9, oberstufe)).toBe(true);
    expect(atRisk(null, sek1)).toBe(false);
  });
  it('uses and converts an own threshold', () => {
    expect(atRisk(4, { ...sek1, riskThreshold: 4 })).toBe(true);
    expect(withScale({ ...sek1, riskThreshold: 4 }, 'points15').riskThreshold).toBe(5);
    expect(withScale(sek1, 'points15').riskThreshold).toBeUndefined();
  });
});

describe('quartileOf', () => {
  it('puts the best quarter first and lets ties share one', () => {
    const values = [1, 2, 3, 4, 5, 6, 2, 2];
    expect(quartileOf(1, values, 'grades')).toBe(1);
    expect(quartileOf(2, values, 'grades')).toBe(1);
    expect(quartileOf(6, values, 'grades')).toBe(4);
    expect(quartileOf(15, [15, 10, 5, 0], 'points15')).toBe(1);
    expect(quartileOf(3, [], 'grades')).toBeNull();
  });
});

describe('sortRows', () => {
  const rows = [
    { id: 'a', v: 3, left: false },
    { id: 'b', v: null, left: false },
    { id: 'c', v: 1, left: true },
    { id: 'd', v: 2, left: false },
  ];
  const sorted = (dir: 'best' | 'worst', scale: 'grades' | 'points15') => sortRows(rows, (r) => r.v, (r) => r.left, dir, scale).map((r) => r.id);
  it('sorts by value, blanks next, students who left last', () => {
    expect(sorted('best', 'grades')).toEqual(['d', 'a', 'b', 'c']);
    expect(sorted('worst', 'grades')).toEqual(['a', 'd', 'b', 'c']);
    expect(sorted('best', 'points15')).toEqual(['a', 'd', 'b', 'c']);
  });
});

describe('series', () => {
  const items = [item('late', '2026-12-01'), item('early', '2026-10-01'), { ...item('gone', '2026-11-01'), excluded: true }, item('spring', '2027-03-01')];
  const values: Record<string, Record<string, number>> = { early: { s: 3, t: 1 }, late: { s: 2 }, gone: { s: 6 }, spring: { t: 4 } };
  const valueOf = (itemId: string, sid: string) => values[itemId]?.[sid] ?? null;
  it('lists a student\'s counting values in time order', () => {
    expect(studentSeries(sek1, items, 's', valueOf, 'year').map((p) => [p.item.id, p.value])).toEqual([['early', 3], ['late', 2]]);
  });
  it('gives the class mean, best and worst per item', () => {
    expect(classSeries(sek1, items, ['s', 't'], valueOf, 'year').map((p) => [p.item.id, p.mean, p.min, p.max])).toEqual([['early', 2, 1, 3], ['late', 2, 2, 2], ['spring', 4, 4, 4]]);
  });
  it('finds where each term starts', () => {
    const ordered = classSeries(sek1, items, ['s', 't'], valueOf, 'year').map((p) => p.item);
    expect(termStarts(sek1, ordered).map((s) => s.at)).toEqual([0, 2]);
  });
});
