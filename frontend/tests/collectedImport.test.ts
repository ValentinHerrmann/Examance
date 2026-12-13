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

  it('builds a table with logins, points from the percent score and the quiz maximum', () => {
    // Regression (manual test of #443): points come from the percent score, never Artemis's feedback-only totalPoints.
    const t = artemisTable([quiz(1, 4), quiz(2, null)], [[{ login: 'ab12', name: 'Ada Muster', score: 75 }], [{ login: 'ab12', name: 'Ada Muster', score: 1.5 }, { login: 'cd34', name: 'Ben Beispiel', score: 2 }]]);
    expect(t.rows.map((r) => [r.login, r.cells])).toEqual([['ab12', ['3', '1.5']], ['cd34', ['', '2']]]);
    expect(t.max).toEqual([4, 100]);
    expect(columnMax(t, 1)).toBe(100);
    expect(artemisTable([quiz(3, 3)], [[{ login: 'x', name: 'X', score: 33.333 }]]).rows[0].cells).toEqual(['1']);
    expect(quizDate(quiz(1, 4))).toBe('2026-10-06');
  });

  it('finds the part a quiz already fills', () => {
    const parts = [{ id: 'p', title: 'Q', date: '2026-10-06', maxPoints: 4, artemis: { host: 'artemis.example.org', courseId: 7, exerciseId: 1 } }];
    expect(partOfQuiz(parts, 'artemis.example.org', 7, 1)?.id).toBe('p');
    expect(partOfQuiz(parts, 'artemis.example.org', 7, 2)).toBeUndefined();
  });
});
