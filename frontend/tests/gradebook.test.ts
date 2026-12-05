// Gradebook (issue #375): scales, schemes, terms, weighted averages, team grades and exam grades.
import { describe, expect, it } from 'vitest';
import type { GradeEntryRecord, GradeItemRecord, StudentRecord } from '../src/lib/db/schema';
import type { GradeRow } from '../src/lib/analytics/examResults';
import { countingItems, itemAverage, studentAverages } from '../src/lib/gradebook/averages';
import { examGradeValues, keyScale } from '../src/lib/gradebook/examGrades';
import { entryValue, formatEntry, formatGrade, gradeToPoints, pointsToGrade, valueChoices } from '../src/lib/gradebook/scales';
import { defaultCategory, itemCategory, itemTerm, schemeFromTemplate, termOf, withScale } from '../src/lib/gradebook/schemes';
import { teamEntries } from '../src/lib/gradebook/teams';

const label = (k: string) => k;
const sek1 = schemeFromTemplate('bavaria_sek1', label);
const oberstufe = schemeFromTemplate('bavaria_oberstufe', label);
const item = (over: Partial<GradeItemRecord>): GradeItemRecord => ({ id: 'i', courseId: 'c', type: 'oral', ...over });

describe('scales', () => {
  it('converts points and grades by the official table', () => {
    expect(pointsToGrade(14)).toBe(1);
    expect(pointsToGrade(11)).toBe(2);
    expect(pointsToGrade(0)).toBe(6);
    expect(gradeToPoints(1)).toBe(14);
    expect(gradeToPoints(6)).toBe(0);
  });

  it('reads tendencies', () => {
    expect(formatGrade(1.7, sek1)).toBe('2+');
    expect(formatGrade(2.3, sek1)).toBe('2-');
    expect(formatGrade(2.5, sek1)).toBe('2.5');
    expect(formatGrade(3, sek1)).toBe('3');
  });

  it('offers 16 tendency choices for grades and 16 point choices', () => {
    expect(valueChoices('grades', sek1).map((c) => c.label)).toContain('1+');
    expect(valueChoices('grades', sek1)).toHaveLength(16);
    expect(valueChoices('points15', sek1)).toHaveLength(16);
    expect(valueChoices('raw', sek1)).toEqual([]);
  });

  it('counts each scale in the course scale', () => {
    expect(entryValue({ value: 2 }, item({}), sek1)).toBe(2);
    expect(entryValue({ value: 11 }, item({ scale: 'points15' }), sek1)).toBe(2);
    expect(entryValue({ symbol: '+' }, item({ scale: 'symbols' }), sek1)).toBe(2);
    expect(entryValue({ symbol: '?' }, item({ scale: 'symbols' }), sek1)).toBeNull();
    // 18/20 = 90 % on the linear-50 key is a 1.
    expect(entryValue({ value: 18 }, item({ scale: 'raw', maxPoints: 20 }), sek1)).toBe(1);
    // 90 % on the points key are 14 points.
    expect(entryValue({ value: 18 }, item({ scale: 'raw', maxPoints: 20 }), oberstufe)).toBe(14);
    expect(entryValue({ value: 5 }, item({ scale: 'raw' }), sek1)).toBeNull();
    expect(formatEntry({ value: 17 }, item({ scale: 'raw', maxPoints: 20 }), sek1)).toBe('17/20');
  });

  it('swaps default symbols with the scale but keeps edited ones', () => {
    expect(withScale(sek1, 'points15').symbols[0].value).toBe(14);
    const edited = { ...sek1, symbols: [{ symbol: '!', value: 1 }] };
    expect(withScale(edited, 'points15').symbols).toEqual(edited.symbols);
  });
});

describe('schemes', () => {
  it('places dates in half-years across the turn of the year', () => {
    expect(termOf('2026-09-20', sek1.terms)).toBe('h1');
    expect(termOf('2027-01-10', sek1.terms)).toBe('h1');
    expect(termOf('2027-02-15', sek1.terms)).toBe('h2');
    expect(termOf('2027-07-20', sek1.terms)).toBe('h2');
    expect(termOf(undefined, sek1.terms)).toBe('h1');
  });

  it('falls back to defaults when an item points at a removed category or term', () => {
    expect(itemCategory(item({ categoryId: 'gone' }), sek1)).toBe('small');
    expect(itemCategory(item({ type: 'exam' }), sek1)).toBe('large');
    expect(defaultCategory('exam', sek1)).toBe('large');
    expect(itemTerm(item({ termId: 'gone', date: '2027-03-01' }), sek1)).toBe('h2');
  });
});

describe('averages', () => {
  const items = [
    item({ id: 'exam', type: 'exam', categoryId: 'large', date: '2026-10-01' }),
    item({ id: 'o1', categoryId: 'small', date: '2026-10-02' }),
    item({ id: 'o2', categoryId: 'small', date: '2026-11-02', weight: 2 }),
    item({ id: 'x', categoryId: 'small', date: '2026-11-03', excluded: true }),
    item({ id: 'late', categoryId: 'small', date: '2027-03-01' }),
  ];
  const values: Record<string, number> = { exam: 2, o1: 1, o2: 4, x: 6, late: 5 };
  const valueOf = (itemId: string) => values[itemId] ?? null;

  it('weights items in a category and categories overall', () => {
    const avg = studentAverages(sek1, items, 's', valueOf, 'h1');
    // small: (1·1 + 4·2) / 3 = 3; overall: (2·2 + 3·1) / 3.
    expect(avg.categories.get('small')).toBe(3);
    expect(avg.overall).toBeCloseTo(7 / 3);
  });

  it('takes every term for the year and leaves out excluded items', () => {
    expect(countingItems(items, sek1, 'year').map((i) => i.id)).toEqual(['exam', 'o1', 'o2', 'late']);
    expect(studentAverages(sek1, items, 's', valueOf, 'year').categories.get('small')).toBe(3.5);
  });

  it('leaves an empty category out of the overall average', () => {
    const avg = studentAverages(sek1, items, 's', (id) => (id === 'o1' ? 1 : null), 'h1');
    expect(avg.categories.get('large')).toBeNull();
    expect(avg.overall).toBe(1);
  });

  it('averages one item over the class', () => {
    expect(itemAverage('o1', ['a', 'b'], (_i, s) => (s === 'a' ? 1 : 3))).toBe(2);
    expect(itemAverage('o1', ['a'], () => null)).toBeNull();
  });
});

describe('teams', () => {
  const team = { id: 't', name: 'A', memberIds: ['a', 'b', 'c'] };
  it('copies a team grade, updates copies and keeps own grades', () => {
    const existing: GradeEntryRecord[] = [
      { id: 'eb', itemId: 'i', studentId: 'b', value: 3, fromTeam: 't' },
      { id: 'ec', itemId: 'i', studentId: 'c', value: 1 },
    ];
    let n = 0;
    const written = teamEntries(team, 'i', { value: 2 }, existing, () => `new${++n}`);
    expect(written.map((e) => [e.studentId, e.id, e.value])).toEqual([
      ['a', 'new1', 2],
      ['b', 'eb', 2],
    ]);
  });
});

describe('exam grades', () => {
  const row = (over: Partial<GradeRow>): GradeRow => ({
    studentPseudonymId: 'p1',
    fallbackCode: '',
    studentName: '',
    totalScore: 10,
    maxPoints: 20,
    percentage: 50,
    grade: '4',
    status: '',
    state: 'complete',
    ...over,
  });
  const students = [{ pseudonymHmac: 'p1', rosterStudentId: 's1' }, { pseudonymHmac: 'p2' }] as StudentRecord[];

  it('keys grades by the course student and counts unlinked rows', () => {
    const out = examGradeValues([row({}), row({ studentPseudonymId: 'p2' }), row({ studentPseudonymId: 'p3', state: 'ungraded', grade: '-' })], students, undefined, 'grades');
    expect(out.byStudent.get('s1')).toEqual({ value: 4, label: '4', provisional: false });
    expect(out.unlinked).toBe(1);
  });

  it('converts a points key into a grade course', () => {
    const key = { preset: 'custom' as const, cutoffs: [{ grade: '15', label: '15', minPercentage: 95 }, { grade: '0', label: '0', minPercentage: 0 }] };
    expect(keyScale(key)).toBe('points15');
    expect(examGradeValues([row({ grade: '11', state: 'partial' })], students, key, 'grades').byStudent.get('s1')).toEqual({ value: 2, label: '11', provisional: true });
  });
});
