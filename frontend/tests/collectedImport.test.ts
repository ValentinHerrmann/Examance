import { describe, expect, it } from 'vitest';
import type { GradeEntryRecord } from '../src/lib/db/schema';
import { artemisTable, columnMax, partOfQuiz, planPoints, pointsToWrite, quizDate } from '../src/lib/gradebook/collectedImport';
import type { GradeTable, RowMatch } from '../src/lib/gradebook/gradeImport';

// Made-up students only (issue #443).
const table: GradeTable = {
  columns: ['Quiz 1', 'Quiz 2'],
  rows: [
    { line: 1, name: 'Ada Muster', cells: ['3', '-'], notes: [] },
    { line: 2, name: 'Ben Beispiel', cells: ['2,5', '9'], notes: [] },
    { line: 3, name: 'Nobody', cells: ['4', '4'], notes: [] },
  ],
};
const matches: RowMatch[] = [
  { row: table.rows[0], studentId: 'a', candidates: ['a'], picked: false },
  { row: table.rows[1], studentId: 'b', candidates: ['b'], picked: false },
  { row: table.rows[2], studentId: null, candidates: [], picked: false },
];
const entries = [{ itemId: 'item', studentId: 'b', parts: { p1: { points: 1 } } }] as unknown as GradeEntryRecord[];

describe('planPoints', () => {
  it('reads decimal commas, treats a dash as empty and skips unmatched rows', () => {
    const cells = planPoints(table, 0, matches, undefined, 4, entries, 'item');
    expect(cells.map((c) => [c.studentId, c.status, c.points])).toEqual([['a', 'new', 3], ['b', 'new', 2.5]]);
    expect(planPoints(table, 1, matches, undefined, 4, entries, 'item').map((c) => c.status)).toEqual(['empty', 'invalid']);
  });

  it('compares with the points of an existing part', () => {
    const cells = planPoints(table, 0, matches, 'p1', 4, entries, 'item');
    expect(cells.map((c) => c.status)).toEqual(['new', 'conflict']);
  });
});

describe('pointsToWrite', () => {
  it('merges columns per student and overwrites only when asked', () => {
    const columns = [{ partId: 'p1', cells: planPoints(table, 0, matches, 'p1', 4, entries, 'item') }];
    expect([...pointsToWrite(columns, false)]).toEqual([['a', { points: { p1: 3 } }]]);
    expect(pointsToWrite(columns, true).get('b')).toEqual({ points: { p1: 2.5 } });
  });
});

describe('Artemis quizzes', () => {
  const quiz = (id: number, max: number | null) => ({ id, title: `Quiz ${id}`, max_points: max, release_date: null, start_date: '2026-10-06T08:00:00Z', due_date: null });

  it('builds a table of percents with logins and the quiz maximum', () => {
    const t = artemisTable([quiz(1, 4), quiz(2, null)], [[{ login: 'ab12', name: 'Ada Muster', score: 75 }], [{ login: 'ab12', name: 'Ada Muster', score: 37.5 }, { login: 'cd34', name: 'Ben Beispiel', score: 50 }]]);
    expect(t.rows.map((r) => [r.login, r.cells])).toEqual([['ab12', ['75', '37.5']], ['cd34', ['', '50']]]);
    expect(t.max).toEqual([4, undefined]);
    // Without a maximum from Artemis the teacher types one; the highest percent is no maximum.
    expect(columnMax(t, 1)).toBeUndefined();
    expect(quizDate(quiz(1, 4))).toBe('2026-10-06');
  });

  it('converts percents with the target part maximum, rounded as Artemis does (review of #443)', () => {
    const t = artemisTable([quiz(1, 5)], [[{ login: 'ab12', name: 'Ada Muster', score: 87.5 }, { login: 'cd34', name: 'Ben Beispiel', score: 100 }]]);
    const rowMatches: RowMatch[] = t.rows.map((row, i) => ({ row, studentId: ['a', 'b'][i], candidates: [], picked: false }));
    // An existing part with 3 points: 87.5 % is 2.6 (the Artemis CSV shows 2.6, not 2.63), 100 % is 3, never invalid against the part's own maximum.
    expect(planPoints(t, 0, rowMatches, 'p1', 3, [], 'item').map((c) => [c.status, c.points])).toEqual([['new', 2.6], ['new', 3]]);
  });

  it('finds the part a quiz already fills', () => {
    const parts = [{ id: 'p', title: 'Q', date: '2026-10-06', maxPoints: 4, artemis: { host: 'artemis.example.org', courseId: 7, exerciseId: 1 } }];
    expect(partOfQuiz(parts, 'artemis.example.org', 7, 1)?.id).toBe('p');
    expect(partOfQuiz(parts, 'artemis.example.org', 7, 2)).toBeUndefined();
  });
});
