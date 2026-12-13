/** Points for a collected grade from an imported table (issue #443): each column fills a new or existing part; the plan is shown before anything is written. Pure: the dialog passes in the table, matches and entries. */

import type { ArtemisQuiz, ArtemisScore } from '#lib/api/integrations';
import type { CollectedPart, GradeEntryRecord } from '#lib/db/schema';
import { parseDecimal } from '#lib/utils/parseDecimal';
import type { CellStatus, GradeTable, RowMatch } from './gradeImport';
import type { CollectedChange } from './markWriter.svelte';

export interface PlannedPoints {
  studentId: string;
  status: CellStatus;
  raw: string;
  points?: number;
  current?: number;
}

const NO_SCORE = /^[-–—]?$/;

function compare(current: number | undefined, points: number): CellStatus {
  if (current === undefined) return 'new';
  return current === points ? 'same' : 'conflict';
}

/** What one column would write into part *partId* (undefined for a new part) with maximum *max*. */
export function planPoints(table: GradeTable, column: number, matches: readonly RowMatch[], partId: string | undefined, max: number, entries: readonly GradeEntryRecord[], itemId: string): PlannedPoints[] {
  const stored = new Map(entries.filter((e) => e.itemId === itemId).map((e) => [e.studentId, e]));
  return matches.flatMap((m): PlannedPoints[] => {
    if (!m.studentId) return [];
    const raw = (m.row.cells[column] ?? '').trim();
    const current = partId ? stored.get(m.studentId)?.parts?.[partId]?.points : undefined;
    if (NO_SCORE.test(raw)) return [{ studentId: m.studentId, status: 'empty', raw, current }];
    const points = parseDecimal(raw);
    if (points === null || points < 0 || points > max) return [{ studentId: m.studentId, status: 'invalid', raw, current }];
    return [{ studentId: m.studentId, status: compare(current, points), raw, points, current }];
  });
}

/** One change per student over every column: new points, and conflicting ones only with *overwrite*. */
export function pointsToWrite(columns: readonly { partId: string; cells: readonly PlannedPoints[] }[], overwrite: boolean): Map<string, CollectedChange> {
  const out = new Map<string, Record<string, number>>();
  for (const { partId, cells } of columns) {
    for (const c of cells) {
      if (c.points === undefined || !(c.status === 'new' || (overwrite && c.status === 'conflict'))) continue;
      out.set(c.studentId, { ...out.get(c.studentId), [partId]: c.points });
    }
  }
  return new Map([...out].map(([sid, points]) => [sid, { points }]));
}

/** Artemis quiz results as an import table: a column per quiz, a row per login, points from the percent score and the quiz's maximum (100 without one). */
export function artemisTable(quizzes: readonly ArtemisQuiz[], scores: readonly (readonly ArtemisScore[])[]): GradeTable {
  const rows = new Map<string, { name: string; cells: string[] }>();
  const max = quizzes.map((q) => q.max_points ?? 100);
  scores.forEach((list, column) => {
    for (const s of list) {
      const row = rows.get(s.login) ?? { name: s.name, cells: quizzes.map(() => '') };
      row.cells[column] = String(Math.round(s.score * max[column]) / 100);
      rows.set(s.login, row);
    }
  });
  return {
    columns: quizzes.map((q) => q.title),
    rows: [...rows].map(([login, r], i) => ({ line: i + 1, name: r.name, login, cells: r.cells, notes: [] })),
    max,
  };
}

/** The day an Artemis quiz was written: its start, else its due or release date. */
export const quizDate = (q: ArtemisQuiz): string => (q.start_date ?? q.due_date ?? q.release_date ?? '').slice(0, 10);

/** The part an Artemis quiz already fills, for a re-import. */
export const partOfQuiz = (parts: readonly CollectedPart[], host: string, courseId: number, quizId: number): CollectedPart | undefined =>
  parts.find((p) => p.artemis?.host === host && p.artemis.courseId === courseId && p.artemis.exerciseId === quizId);

/** A column's maximum: the table's `Max` row, else its highest score. */
export function columnMax(table: GradeTable, column: number): number | undefined {
  const given = table.max?.[column];
  if (given !== undefined) return given;
  const values = table.rows.map((r) => parseDecimal(r.cells[column] ?? '')).filter((v): v is number => v !== null);
  return values.length ? Math.max(...values) : undefined;
}
