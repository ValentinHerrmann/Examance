// Gradebook (issue #375): scales, schemes, terms, weighted averages, team grades and exam grades.
import { describe, expect, it } from 'vitest';
import type { GradeEntryRecord, GradeItemRecord, StudentRecord } from '../src/lib/db/schema';
import type { GradeRow } from '../src/lib/analytics/examResults';
import { countingItems, itemAverage, studentAverages } from '../src/lib/gradebook/averages';
import { keyScale } from '../src/lib/analytics/gradingKey';
import { valueLookup } from '../src/lib/gradebook/gradebookData';
import { examGradeFor, examGradeValues, openConflicts } from '../src/lib/gradebook/examGrades';
import { convertMark, entryValue, formatEntry, formatGrade, gradeToPoints, itemCourseScale, itemScale, labelToScale, parseGradeInput, pickerModel, pointsToGrade, tendencyAllowed } from '../src/lib/gradebook/scales';
import { applyTemplate, courseStartYear, courseYears, defaultCategory, examCategory, itemCategory, itemsCountedIn, itemTerm, newCategoryId, newTermId, schemeFromTemplate, orderedTerms, schemeInvalid, symbolRenames, termOf, termRange, withScale } from '../src/lib/gradebook/schemes';
import { teamEntries, teamTargets } from '../src/lib/gradebook/teams';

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
    expect(parseGradeInput('2,5', 'grades', sek1)).toEqual({ value: 2 });
    expect(parseGradeInput('2,7', 'grades', sek1)).toEqual({ value: 3 });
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
    // A points column and an exam graded in points count the same whole grade (10 points = 2,33 → 2).
    expect(entryValue({ value: 10 }, item({ scale: 'points15' }), sek1)).toBe(2);
    expect(labelToScale('10', 'points15', 'grades')).toBe(2);
    expect(entryValue({ symbol: '+' }, item({ scale: 'symbols' }), sek1)).toBe(2);
    expect(entryValue({ symbol: '?' }, item({ scale: 'symbols' }), sek1)).toBeNull();
    // 18/20 = 90 % on the linear-50 key is a 1.
    expect(entryValue({ value: 18 }, item({ scale: 'raw', maxPoints: 20 }), sek1)).toBe(1);
    // 90 % on the points key are 14 points.
    expect(entryValue({ value: 18 }, item({ scale: 'raw', maxPoints: 20 }), oberstufe)).toBe(14);
    expect(entryValue({ value: 5 }, item({ scale: 'raw' }), sek1)).toBeNull();
    // A custom key labelled "1,5" counts as the whole grade 1 (#467).
    const halfKey = { preset: 'custom' as const, cutoffs: [{ grade: '1,5', label: '1,5', minPercentage: 90 }, { grade: '6', label: '6', minPercentage: 0 }] };
    expect(entryValue({ value: 18 }, item({ scale: 'raw', maxPoints: 20, gradingKey: halfKey }), sek1)).toBe(1);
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
    // Sheet results on a converting column are rounded on the scale they are stored in.
    expect(itemCourseScale({ convertFrom: 'grades' }, oberstufe)).toBe('grades');
    expect(itemCourseScale({ scale: 'symbols' }, oberstufe)).toBeUndefined();
    expect(itemCourseScale({}, null)).toBeUndefined();
  });

  it('swaps default symbols with the scale and converts edited ones', () => {
    expect(withScale(sek1, 'points15').symbols[0].value).toBe(14);
    // Regression (A2): edited symbols kept their grade values on the points scale (a "1" became 1 point).
    const edited = { ...sek1, symbols: [{ symbol: '!', value: 1 }, { symbol: '?', value: null }] };
    expect(withScale(edited, 'points15').symbols).toEqual([{ symbol: '!', value: 14 }, { symbol: '?', value: null }]);
    expect(withScale({ ...oberstufe, symbols: [{ symbol: '!', value: 10 }] }, 'grades').symbols).toEqual([{ symbol: '!', value: 2.33 }]);
  });

  it('converts the participation thresholds with the scale', () => {
    const points = { ...sek1, participation: { calc: 'points' as const, thresholds: [{ minPoints: 5, value: 1 }, { minPoints: 0, value: 4 }] } };
    expect(withScale(points, 'points15').participation?.thresholds).toEqual([{ minPoints: 5, value: 14 }, { minPoints: 0, value: 5 }]);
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
    expect(withScale(own, 'points15').symbols).toEqual([{ symbol: 'x', value: 14 }]);
  });

  it('falls back to defaults when an item points at a removed category or term', () => {
    expect(itemCategory(item({ categoryId: 'gone' }), sek1)).toBe('small');
    expect(itemCategory(item({ type: 'exam' }), sek1)).toBe('large');
    expect(defaultCategory('exam', sek1)).toBe('large');
    expect(itemTerm(item({ termId: 'gone', date: '2027-03-01' }), sek1)).toBe('h2');
  });

  it('never gives a new category or term the id of a deleted one (#467)', () => {
    // Regression: ids were `c<count+1>`, so items of a deleted category moved into the next new one.
    // A scheme of c1 after deleting c2: the next category must not be c2 again.
    expect(newCategoryId()).not.toBe('c2');
    expect(newTermId()).not.toBe('t2');
    expect(newCategoryId()).not.toBe(newCategoryId());
    expect(newTermId()).not.toBe(newTermId());
  });
});

describe('courses over two school years (issue #408)', () => {
  it('gives the Oberstufe four half-years over two school years', () => {
    expect(oberstufe.terms.map((term) => [term.id, term.start, term.yearOffset ?? 0])).toEqual([
      ['h1', '08-01', 0],
      ['h2', '02-15', 0],
      ['h3', '08-01', 1],
      ['h4', '02-15', 1],
    ]);
    expect(courseYears(oberstufe)).toBe(2);
    expect(courseYears(sek1)).toBe(1);
  });

  it('places dates by the full date from the course start year', () => {
    expect(termOf('2025-10-01', oberstufe.terms, 2025)).toBe('h1');
    expect(termOf('2026-03-01', oberstufe.terms, 2025)).toBe('h2');
    expect(termOf('2026-10-01', oberstufe.terms, 2025)).toBe('h3');
    expect(termOf('2027-03-01', oberstufe.terms, 2025)).toBe('h4');
  });

  it('holds dates before and after the course inside it', () => {
    expect(termOf('2024-10-01', oberstufe.terms, 2025)).toBe('h1');
    expect(termOf('2028-03-01', oberstufe.terms, 2025)).toBe('h4');
  });

  it('keeps the first school year without a start year', () => {
    expect(termOf('2026-10-01', oberstufe.terms)).toBe('h1');
    expect(termOf('2027-03-01', oberstufe.terms, null)).toBe('h2');
  });

  it('gives term ranges in the right school year', () => {
    expect(termRange('2025-12-01', oberstufe.terms, 2025)).toEqual({ from: '2025-08-01', to: '2026-02-14' });
    expect(termRange('2026-03-01', oberstufe.terms, 2025)).toEqual({ from: '2026-02-15', to: '2026-07-31' });
    expect(termRange('2026-12-01', oberstufe.terms, 2025)).toEqual({ from: '2026-08-01', to: '2027-02-14' });
    expect(termRange('2027-05-01', oberstufe.terms, 2025)).toEqual({ from: '2027-02-15', to: '2027-07-31' });
    expect(termRange('2026-12-01', sek1.terms, 2025)).toEqual({ from: '2026-08-01', to: '2027-02-14' });
    // After the course has ended a date keeps to the course's real last terms.
    expect(termRange('2027-10-01', oberstufe.terms, 2025)).toEqual({ from: '2026-08-01', to: '2027-02-14' });
  });

  it('places an item without a term by its date in the course', () => {
    expect(itemTerm({ date: '2026-11-01' }, oberstufe, 2025)).toBe('h3');
    expect(itemTerm({ date: '2026-11-01', termId: 'h2' }, oberstufe, 2025)).toBe('h2');
  });

  it('orders terms by school year, then start', () => {
    const shuffled = [oberstufe.terms[2], oberstufe.terms[1], oberstufe.terms[3], oberstufe.terms[0]];
    expect(orderedTerms(shuffled).map((term) => term.id)).toEqual(['h1', 'h2', 'h3', 'h4']);
  });

  it('reads the start year from the school year, else from the creation date', () => {
    expect(courseStartYear({ schoolYear: '2025/26' })).toBe(2025);
    expect(courseStartYear({ schoolYear: 'Q12', createdAt: '2026-09-15T10:00:00Z' })).toBe(2026);
    expect(courseStartYear({ createdAt: '2026-03-15T10:00:00Z' })).toBe(2025);
    expect(courseStartYear({})).toBeNull();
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

  it('writes no empty entries for a cleared team mark (A17)', () => {
    // Regression: the team's "✕" stored an empty grade for every member.
    expect(teamEntries(team, 'i', {}, [])).toEqual([]);
  });

  it('never reaches members who left or were deleted (B2)', () => {
    // Regression: a team's stored member list still held departed students, who got the team's grade.
    expect(teamEntries(team, 'i', { value: 2 }, [], () => 'n', ['a', 'c']).map((e) => e.studentId)).toEqual(['a', 'c']);
    const copies: GradeEntryRecord[] = [{ id: 'eb', itemId: 'i', studentId: 'b', value: 3, fromTeam: 't' }];
    expect(teamTargets(team, 'i', copies, ['a']).map((x) => x.studentId)).toEqual(['a']);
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

  it('counts none of several graded papers of one student until the teacher picks one (#467)', () => {
    const twice = [{ pseudonymHmac: 'p1', rosterStudentId: 's1' }, { pseudonymHmac: 'p9', rosterStudentId: 's1' }] as StudentRecord[];
    const out = examGradeValues([row({}), row({ studentPseudonymId: 'p9', grade: '2' })], twice, undefined, 'grades');
    expect(out.byStudent.has('s1')).toBe(false);
    expect(out.conflicts.get('s1')?.map((c) => [c.pseudonym, c.grade.value])).toEqual([['p1', 4], ['p9', 2]]);
    const exam = item({ id: 'x', type: 'exam', examId: 'e' });
    expect(examGradeFor(out, exam, 's1')).toBeUndefined();
    expect(examGradeFor(out, { ...exam, examRowPicks: { s1: 'p9' } }, 's1')?.value).toBe(2);
    expect(openConflicts([exam], new Map([['e', out]]))).toBe(1);
    expect(openConflicts([{ ...exam, examRowPicks: { s1: 'p1' } }], new Map([['e', out]]))).toBe(0);
    const value = valueLookup({ items: [exam], entries: [] }, sek1, new Map([['e', out]]));
    expect(value('x', 's1')).toBeNull();
    expect(valueLookup({ items: [{ ...exam, examRowPicks: { s1: 'p1' } }], entries: [] }, sek1, new Map([['e', out]]))('x', 's1')).toBe(4);
  });

  it('converts a points key into a grade course', () => {
    const key = { preset: 'custom' as const, cutoffs: [{ grade: '15', label: '15', minPercentage: 95 }, { grade: '0', label: '0', minPercentage: 0 }] };
    expect(keyScale(key)).toBe('points15');
    expect(examGradeValues([row({ grade: '11', state: 'partial' })], students, key, 'grades').byStudent.get('s1')).toEqual({ value: 2, label: '11', provisional: true });
  });

  it('counts decimal exam grades as whole grades, a half to the better one (#467)', () => {
    const key = { preset: 'custom' as const, cutoffs: [{ grade: '1,5', label: '1,5', minPercentage: 90 }, { grade: '6', label: '6', minPercentage: 0 }] };
    expect(keyScale(key)).toBe('grades');
    const value = (grade: string) => examGradeValues([row({ grade })], students, key, 'grades').byStudent.get('s1')?.value;
    expect(value('1,5')).toBe(1);
    expect(value('2,7')).toBe(3);
    expect(value('2.5')).toBe(2);
  });
});

describe('scheme edits (release review)', () => {
  it('offers the exam category only for a Schulaufgabe (A3)', () => {
    expect(examCategory('Schulaufgabe', sek1)).toBe('large');
    expect(examCategory(' schulaufgabe ', sek1)).toBe('large');
    expect(examCategory('Kurzarbeit', sek1)).toBe('small');
    expect(examCategory(undefined, sek1)).toBe('small');
  });

  it('keeps own symbols, participation and terms when another template is chosen (A15)', () => {
    // Regression: choosing a template replaced the whole scheme.
    const own = {
      ...sek1,
      symbols: [{ symbol: '!', value: 1, points: 3 }],
      terms: [{ id: 't1', name: 'Year', start: '09-01' }],
      participation: { calc: 'points' as const, thresholds: [{ minPoints: 3, value: 2 }] },
    };
    const next = applyTemplate(own, 'bavaria_oberstufe', label);
    expect(next.scale).toBe('points15');
    expect(next.categories.map((c) => c.id)).toEqual(['exams', 'small']);
    // The Oberstufe spans two school years, so its four half-years replace the one-year terms (issue #408).
    expect(next.terms.map((term) => term.id)).toEqual(['h1', 'h2', 'h3', 'h4']);
    expect(applyTemplate(own, 'simple', label).terms).toEqual(own.terms);
    expect(next.symbols).toEqual([{ symbol: '!', value: 14, points: 3 }]);
    expect(next.participation?.thresholds).toEqual([{ minPoints: 3, value: 11 }]);
    expect(applyTemplate(sek1, 'bavaria_oberstufe', label).symbols).toEqual(oberstufe.symbols);
  });

  it('finds renamed symbols by their row, swaps included (A14)', () => {
    const renames = symbolRenames(['+', '-', null], [{ symbol: '-' }, { symbol: ' + ' }, { symbol: 'x' }]);
    expect([...renames]).toEqual([
      ['+', '-'],
      ['-', '+'],
    ]);
    expect(symbolRenames(['+'], [{ symbol: '+' }]).size).toBe(0);
  });

  it('refuses blank or doubled symbol names in both focuses (A14)', () => {
    const blank = { ...sek1, symbols: [{ symbol: ' ', value: 1 }] };
    const twice = { ...sek1, symbols: [{ symbol: '+', value: 1 }, { symbol: '+ ', value: 2 }] };
    expect(schemeInvalid(blank)).toBe(true);
    expect(schemeInvalid(twice, 'participation')).toBe(true);
  });
});

describe('removing a category or term (#467)', () => {
  it('counts the grades that would move, exams without a stored category included', () => {
    const items = [
      item({ id: 'x', type: 'exam', examId: 'e' }),
      item({ id: 'o', categoryId: 'small', date: '2026-10-01' }),
      item({ id: 'p', categoryId: 'large', termId: 'h2' }),
      item({ id: 'f', type: 'final', termId: 'h2' }),
    ];
    expect(itemsCountedIn('category', 'large', items, sek1)).toBe(2);
    expect(itemsCountedIn('category', 'small', items, sek1)).toBe(1);
    expect(itemsCountedIn('term', 'h2', items, sek1)).toBe(2);
    expect(itemsCountedIn('category', 'large', items, undefined)).toBe(0);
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

  it('keeps participation steps and the risk threshold on the scale, symbol values free (#467)', () => {
    const steps = (value: number) => ({ ...sek1, participation: { calc: 'points' as const, thresholds: [{ minPoints: 40, value }] } });
    expect(schemeInvalid(steps(2))).toBe(false);
    expect(schemeInvalid(steps(0))).toBe(true);
    expect(schemeInvalid(steps(7), 'participation')).toBe(true);
    expect(schemeInvalid({ ...steps(0), scale: 'points15' })).toBe(false);
    expect(schemeInvalid({ ...steps(16), scale: 'points15' })).toBe(true);
    expect(schemeInvalid({ ...sek1, participation: { calc: 'mean', thresholds: [{ minPoints: 1, value: 9 }] } })).toBe(false);
    expect(schemeInvalid({ ...sek1, riskThreshold: 4.5 })).toBe(false);
    expect(schemeInvalid({ ...sek1, riskThreshold: 7 })).toBe(true);
    expect(schemeInvalid({ ...sek1, riskThreshold: 7 }, 'participation')).toBe(false);
    expect(schemeInvalid({ ...sek1, symbols: [{ symbol: '+', value: 17 }] })).toBe(false);
  });
});
