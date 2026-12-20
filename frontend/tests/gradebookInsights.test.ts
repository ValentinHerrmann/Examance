// Gradebook visualisation: orientation, trends, distributions, missing marks, risk, quartiles and sorting.
import { describe, expect, it } from 'vitest';
import type { GradeItemRecord } from '../src/lib/db/schema';
import { atRisk, better, chartDepth, classSeries, distribution, mostlyFilled, quartileOf, reportSuggestion, riskThresholdOf, sortRows, studentSeries, termStarts, timeline, fillSegments, trendOf, type FillPiece, type FillSegment } from '../src/lib/gradebook/insights';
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
    expect(studentSeries(timeline(sek1, items, 'year'), 's', valueOf).map((p) => [p.item.id, p.value])).toEqual([['early', 3], ['late', 2]]);
  });
  it('gives the class mean, best and worst per item', () => {
    expect(classSeries(sek1, items, ['s', 't'], valueOf, 'year').map((p) => [p.item.id, p.mean, p.min, p.max])).toEqual([['early', 2, 1, 3], ['late', 2, 2, 2], ['spring', 4, 4, 4]]);
  });
  it('finds where each term starts', () => {
    const ordered = classSeries(sek1, items, ['s', 't'], valueOf, 'year').map((p) => p.item);
    expect(termStarts(sek1, ordered).map((s) => s.at)).toEqual([0, 2]);
  });
});

describe('reportSuggestion', () => {
  it('keeps x.50 on the better grade and offers it again on x.51–x.55', () => {
    expect(reportSuggestion(1.5, 'grades')).toEqual({ grade: 1 });
    expect(reportSuggestion(1.51, 'grades')).toEqual({ grade: 2, alternative: 1 });
    expect(reportSuggestion(1.55, 'grades')).toEqual({ grade: 2, alternative: 1 });
    expect(reportSuggestion(1.56, 'grades')).toEqual({ grade: 2 });
    expect(reportSuggestion(2.5, 'grades')).toEqual({ grade: 2 });
    expect(reportSuggestion(2.51, 'grades')).toEqual({ grade: 3, alternative: 2 });
  });
  it('reads the average at the two decimals shown', () => {
    expect(reportSuggestion(2.504, 'grades')).toEqual({ grade: 2 });
    expect(reportSuggestion(2.556, 'grades')).toEqual({ grade: 3 });
  });
  it('stays within 1 to 6', () => {
    expect(reportSuggestion(1, 'grades')).toEqual({ grade: 1 });
    expect(reportSuggestion(6, 'grades')).toEqual({ grade: 6 });
    expect(reportSuggestion(5.52, 'grades')).toEqual({ grade: 6, alternative: 5 });
  });
  it('rounds points plainly without an alternative', () => {
    expect(reportSuggestion(10.5, 'points15')).toEqual({ grade: 11 });
    expect(reportSuggestion(10.49, 'points15')).toEqual({ grade: 10 });
    expect(reportSuggestion(10.52, 'points15')).toEqual({ grade: 11 });
    expect(reportSuggestion(15, 'points15')).toEqual({ grade: 15 });
  });
});

describe('fillSegments', () => {
  const slopeIn = (p: FillPiece) => (3 * (p.c1 - p.y0)) / (p.x1 - p.x0);
  const slopeOut = (p: FillPiece) => (3 * (p.y1 - p.c2)) / (p.x1 - p.x0);
  it('fills nothing before the first or after the last value', () => {
    const fill = fillSegments([null, 2, 4, null]);
    expect(fill[0]).toBeNull();
    expect(fill[3]).toBeNull();
    expect(fill[1]?.value).toBe(2);
  });
  it('meets at the neighbours\' mean with the same slope on both sides of a border', () => {
    const [a, b] = fillSegments([2, 4]) as FillSegment[];
    const out = a.pieces[a.pieces.length - 1];
    const into = b.pieces[0];
    expect(out.x1).toBe(100);
    expect(into.x0).toBe(0);
    expect(out.y1).toBeCloseTo(3);
    expect(into.y0).toBeCloseTo(3);
    expect(slopeOut(out)).toBeCloseTo(slopeIn(into));
    expect(a.pieces[0]).toMatchObject({ x0: 0, x1: 75, y0: 2, y1: 2 });
  });
  it('keeps equal neighbours flat', () => {
    const fill = fillSegments([3, 3]) as FillSegment[];
    expect(fill.flatMap((f) => f.pieces.flatMap((p) => [p.y0, p.c1, p.c2, p.y1]))).toEqual(Array(16).fill(3));
  });
  it('bridges an empty cell with one smooth stretch and no value', () => {
    const gap = fillSegments([1, null, 3])[1] as FillSegment;
    expect(gap.value).toBeNull();
    expect(gap.pieces).toHaveLength(1);
    expect(gap.pieces[0].y0).toBeLessThan(2);
    expect(gap.pieces[0].y1).toBeGreaterThan(2);
  });
  it('leaves a single value flat across its cell', () => {
    expect(fillSegments([null, 5])[1]).toEqual({ pieces: [{ x0: 0, x1: 100, y0: 5, c1: 5, c2: 5, y1: 5 }], value: 5 });
  });
});

describe('chartDepth', () => {
  it('puts better marks up on both scales and clamps', () => {
    expect(chartDepth(1, 'grades')).toBe(0);
    expect(chartDepth(6, 'grades')).toBe(1);
    expect(chartDepth(15, 'points15')).toBe(0);
    expect(chartDepth(-1, 'points15')).toBe(1);
  });
});
