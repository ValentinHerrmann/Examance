import { describe, expect, it } from 'vitest';
import type { CourseRecord, GradeEntryRecord, GradeItemRecord, GradingScheme, RubricContent } from '../src/lib/db/schema';
import { courseOpenSets } from '../src/lib/gradebook/openSets';
import type { RosterData } from '../src/lib/courses/courseRoster';

const scheme = { terms: [{ id: 'h1', name: '1. Hj', start: '09-01' }, { id: 'h2', name: '2. Hj', start: '02-15' }] } as unknown as GradingScheme;
const content: RubricContent = { mode: 'points', levels: [0, 1, 2], grades: [{ id: 'g', title: 'Note', sections: [{ id: 's', title: 'A', rows: [{ id: 'r', kind: 'criterion', title: 'K' }] }] }] };
const course: CourseRecord = { id: 'c', title: '10b', gradingScheme: scheme };
const roster: RosterData = {
  courses: [course, { id: 'old', title: '9a', archivedAt: '2026-01-01', gradingScheme: scheme }],
  students: ['a', 'b', 'c'].map((id) => ({ id, studentName: id })),
  enrolments: [...['a', 'b'].map((id) => ({ id: `e${id}`, courseId: 'c', studentId: id })), { id: 'ec', courseId: 'c', studentId: 'c', leftOn: '2026-10-01' }],
};
const TODAY = '2026-12-06';
const item = (over: Partial<GradeItemRecord>): GradeItemRecord => ({ id: 'i', courseId: 'c', type: 'abfrage', title: 'Ex', date: '2026-11-20', ...over });
const mark = (itemId: string, studentId: string, over: Partial<GradeEntryRecord> = {}): GradeEntryRecord => ({ id: `${itemId}-${studentId}`, itemId, studentId, value: 2, ...over });
const open = (items: GradeItemRecord[], entries: GradeEntryRecord[]) => courseOpenSets(roster, items, entries, TODAY).get('c') ?? [];

describe('courseOpenSets over two school years (issue #408)', () => {
  const two = {
    terms: [
      { id: 'h1', name: '1', start: '08-01' },
      { id: 'h2', name: '2', start: '02-15' },
      { id: 'h3', name: '3', start: '08-01', yearOffset: 1 },
      { id: 'h4', name: '4', start: '02-15', yearOffset: 1 },
    ],
  } as unknown as GradingScheme;
  const q: CourseRecord = { id: 'c', title: 'Q12', schoolYear: '2025/26', gradingScheme: two };
  const qRoster: RosterData = { ...roster, courses: [q] };
  it('takes the third half-year as the current one in the second school year', () => {
    const items = [item({ id: 'now', date: '2026-11-20', termId: 'h3' }), item({ id: 'first', date: '2025-11-20', termId: 'h1' }), item({ id: 'undated', date: undefined, termId: 'h3' })];
    expect((courseOpenSets(qRoster, items, [], TODAY).get('c') ?? []).map((s) => s.key)).toEqual(['now', 'undated']);
  });
});

describe('courseOpenSets', () => {
  it('lists a set an active student still lacks, with its class-list link', () => {
    expect(open([item({})], [mark('i', 'a')])).toMatchObject([{ key: 'i', kind: 'plain', graded: 1, total: 2, href: '/courses/c/grades?grade=i' }]);
  });
  it('counts a symbol as graded and ignores students who left', () => {
    expect(open([item({})], [mark('i', 'a'), mark('i', 'b', { value: undefined, symbol: 'abs' })])).toEqual([]);
  });
  it('skips exams, final grades, other terms and archived courses', () => {
    const items = [item({ id: 'x', type: 'exam' }), item({ id: 'f', type: 'final' }), item({ id: 'p', date: '2026-03-01' }), item({ id: 'o', courseId: 'old' })];
    expect(open(items, [])).toEqual([]);
    expect(courseOpenSets(roster, items, [], TODAY).has('old')).toBe(false);
  });
  it('leaves out a set of the same term a school year earlier', () => {
    expect(open([item({ id: 'last', date: '2025-11-20', termId: 'h1' })], [])).toEqual([]);
  });
  it('lists a criterion sheet use once, opening its Grade tab', () => {
    const rubric = { sheetId: 's', sheetName: 'Referat', content, gradeId: 'g' };
    const items = [item({ id: 'r1', type: 'presentation', rubric, rubricGroup: 'u' }), item({ id: 'r2', type: 'presentation', rubric, rubricGroup: 'u' })];
    expect(open(items, [mark('r1', 'a', { criteria: { r: { value: 2 } } }), mark('r2', 'a', { criteria: { r: { value: 1 } } })])).toMatchObject([{ key: 'u', kind: 'sheet', title: 'Referat', graded: 1, href: '/courses/c/grades/sheets/u?tab=grade' }]);
  });
  it('links a participation period to its period and sorts newest first', () => {
    const items = [item({ id: 'old1', date: '2026-09-20' }), item({ id: 'm', type: 'oral', date: '2026-09-01', termId: 'h1', participation: { from: '2026-09-01', to: '2027-02-14' } }), item({ id: 'new1', date: '2026-12-01' })];
    expect(open(items, []).map((s) => [s.key, s.kind])).toEqual([['new1', 'plain'], ['old1', 'plain'], ['m', 'participation']]);
    expect(open(items, []).find((s) => s.key === 'm')?.href).toBe('/courses/c/participation?item=m');
  });
});
