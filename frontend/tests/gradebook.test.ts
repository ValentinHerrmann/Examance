// Gradebook (issue #375): scales, schemes, terms, weighted averages, team grades and exam grades.
import { describe, expect, it } from 'vitest';
import type { GradeEntryRecord, GradeItemRecord, StudentRecord } from '../src/lib/db/schema';
import type { GradeRow } from '../src/lib/analytics/examResults';
import { countingItems, itemAverage, studentAverages } from '../src/lib/gradebook/averages';
import { examGradeValues, keyScale } from '../src/lib/gradebook/examGrades';
import { convertMark, entryValue, formatEntry, formatGrade, gradeToPoints, itemScale, parseGradeInput, pickerModel, pointsToGrade, tendencyAllowed } from '../src/lib/gradebook/scales';
import { defaultCategory, itemCategory, itemTerm, schemeFromTemplate, schemeInvalid, termOf, termRange, withScale } from '../src/lib/gradebook/schemes';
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

  it('shows tendencies only on whole grades', () => {
    expect(formatGrade(2, '+')).toBe('2+');
    expect(formatGrade(2, '-')).toBe('2-');
    expect(formatGrade(2.5, '+')).toBe('2.5');
    expect(formatGrade(3)).toBe('3');
    expect(formatEntry({ value: 2, tendency: '-' }, item({}), sek1)).toBe('2-');
    expect(formatEntry({ value: 2, tendency: '-' }, item({}), { ...sek1, tendencies: false })).toBe('2');
  });

  it('offers digits with tendencies, point groups, symbols and a field for raw points', () => {
    expect(pickerModel('grades', sek1)).toEqual({ kind: 'grades', digits: [1, 2, 3, 4, 5, 6], tendencies: true });
    expect(pickerModel('points15', sek1)).toEqual({ kind: 'points', groups: [[15, 14, 13], [12, 11, 10], [9, 8, 7], [6, 5, 4], [3, 2, 1], [0]] });
    expect(pickerModel('raw', sek1)).toEqual({ kind: 'raw' });
    expect(tendencyAllowed(1, '+')).toBe(false);
    expect(tendencyAllowed(6, '-')).toBe(false);
    expect(tendencyAllowed(6, '+')).toBe(true);
  });

  it('reads typed marks', () => {
    expect(parseGradeInput('2-', 'grades', sek1)).toEqual({ value: 2, tendency: '-' });
    expect(parseGradeInput(' 3 + ', 'grades', sek1)).toEqual({ value: 3, tendency: '+' });
    expect(parseGradeInput('2\u2212', 'grades', sek1)).toEqual({ value: 2, tendency: '-' });
    expect(parseGradeInput('2,5', 'grades', sek1)).toEqual({ value: 2.5 });
    expect(parseGradeInput('1+', 'grades', sek1)).toBeNull();
    expect(parseGradeInput('7', 'grades', sek1)).toBeNull();
    expect(parseGradeInput('2-', 'grades', { ...sek1, tendencies: false })).toEqual({ value: 2, tendency: undefined });
    expect(parseGradeInput('11', 'points15', sek1)).toEqual({ value: 11 });
    expect(parseGradeInput('16', 'points15', sek1)).toBeNull();
    expect(parseGradeInput('17,5', 'raw', sek1, 20)).toEqual({ value: 17.5 });
    expect(parseGradeInput('21', 'raw', sek1, 20)).toBeNull();
    expect(parseGradeInput(sek1.symbols[0].symbol, 'symbols', sek1)).toEqual({ symbol: sek1.symbols[0].symbol });
    expect(parseGradeInput('', 'grades', sek1)).toBeNull();
  });

  it('counts each scale in the course scale', () => {
    expect(entryValue({ value: 2 }, item({}), sek1)).toBe(2);
    // Tendencies only show: 2+ and 2- count as 2.
    expect(entryValue({ value: 2, tendency: '+' }, item({}), sek1)).toBe(2);
    expect(entryValue({ value: 2, tendency: '-' }, item({}), sek1)).toBe(2);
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

  it('converts marks between the course scales by the official table', () => {
    expect(convertMark({ value: 2, tendency: '+' }, 'grades', 'points15', true)).toEqual({ value: 12, tendency: undefined });
    expect(convertMark({ value: 2 }, 'grades', 'points15', true)).toEqual({ value: 11, tendency: undefined });
    expect(convertMark({ value: 1, tendency: '-' }, 'grades', 'points15', true)).toEqual({ value: 13, tendency: undefined });
    expect(convertMark({ value: 6, tendency: '+' }, 'grades', 'points15', true)).toEqual({ value: 0, tendency: undefined });
    expect(convertMark({ value: 12 }, 'points15', 'grades', true)).toEqual({ value: 2, tendency: '+' });
    expect(convertMark({ value: 10 }, 'points15', 'grades', true)).toEqual({ value: 2, tendency: '-' });
    expect(convertMark({ value: 15 }, 'points15', 'grades', true)).toEqual({ value: 1, tendency: undefined });
    expect(convertMark({ value: 0 }, 'points15', 'grades', true)).toEqual({ value: 6, tendency: undefined });
    expect(convertMark({ value: 12 }, 'points15', 'grades', false)).toEqual({ value: 2, tendency: undefined });
  });

  it('reads an item still being converted on its old scale', () => {
    // Regression: switching the course scale reinterpreted every stored grade.
    expect(itemScale({ convertFrom: 'grades' }, oberstufe)).toBe('grades');
    expect(entryValue({ value: 2 }, item({ convertFrom: 'grades' }), oberstufe)).toBe(11);
    expect(itemScale({ scale: 'symbols', convertFrom: 'grades' }, oberstufe)).toBe('symbols');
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

  it('gives the dates of the term holding a date, across the turn of the year (issue #389)', () => {
    expect(termRange('2026-12-06', sek1.terms)).toEqual({ from: '2026-08-01', to: '2027-02-14' });
    expect(termRange('2027-01-10', sek1.terms)).toEqual({ from: '2026-08-01', to: '2027-02-14' });
    expect(termRange('2027-02-15', sek1.terms)).toEqual({ from: '2027-02-15', to: '2027-07-31' });
    expect(termRange('2027-07-31', sek1.terms)).toEqual({ from: '2027-02-15', to: '2027-07-31' });
    expect(termRange('2027-08-01', sek1.terms)).toEqual({ from: '2027-08-01', to: '2028-02-14' });
  });

  it('handles leap years, late first terms and no terms in a term range', () => {
    const terms = [
      { id: 'a', name: 'A', start: '09-10' },
      { id: 'b', name: 'B', start: '03-01' },
    ];
    expect(termRange('2027-12-01', terms)).toEqual({ from: '2027-09-10', to: '2028-02-29' });
    expect(termRange('2026-12-01', terms)).toEqual({ from: '2026-09-10', to: '2027-02-28' });
    expect(termRange('2026-08-20', terms)).toEqual({ from: '2026-08-01', to: '2027-02-28' });
    expect(termRange('2027-05-01', terms)).toEqual({ from: '2027-03-01', to: '2027-07-31' });
    expect(termRange('2027-05-01', [])).toEqual({ from: '2026-08-01', to: '2027-07-31' });
  });

  it('gives the template symbols points and still swaps symbols saved before points existed', () => {
    expect(sek1.symbols.map((s) => s.points)).toEqual([2, 1, 0, -1, -2]);
    const legacy = { ...sek1, symbols: sek1.symbols.map(({ symbol, value }) => ({ symbol, value })) };
    expect(withScale(legacy, 'points15').symbols.map((s) => s.value)).toEqual([14, 11, 8, 5, 2]);
    const own = { ...sek1, symbols: [{ symbol: 'x', value: 1 }] };
    expect(withScale(own, 'points15').symbols).toEqual(own.symbols);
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

describe('scheme validity', () => {
  it('blocks a blank term in the full dialog but not in the participation focus, which hides terms (regression)', () => {
    const blank = { ...sek1, terms: sek1.terms.map((term, i) => (i === 0 ? { ...term, name: ' ' } : term)) };
    expect(schemeInvalid(sek1)).toBe(false);
    expect(schemeInvalid(blank)).toBe(true);
    expect(schemeInvalid({ ...sek1, categories: [] })).toBe(true);
    expect(schemeInvalid(blank, 'participation')).toBe(false);
  });
});
