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

/** Points from a percent of *max*, to one decimal as Artemis rounds by default, so the API import matches its CSV export. */
const fromPercent = (percent: number, max: number) => Math.round((percent * max) / 10) / 10;

/** What one column would write into part *partId* (undefined for a new part) with maximum *max*. */
export function planPoints(table: GradeTable, column: number, matches: readonly RowMatch[], partId: string | undefined, max: number, entries: readonly GradeEntryRecord[], itemId: string): PlannedPoints[] {
  const stored = new Map(entries.filter((e) => e.itemId === itemId).map((e) => [e.studentId, e]));
  return matches.flatMap((m): PlannedPoints[] => {
    if (!m.studentId) return [];
    const raw = (m.row.cells[column] ?? '').trim();
    const current = partId ? stored.get(m.studentId)?.parts?.[partId]?.points : undefined;
    if (NO_SCORE.test(raw)) return [{ studentId: m.studentId, status: 'empty', raw, current }];
    const read = parseDecimal(raw);
    const points = read !== null && table.percent?.[column] ? fromPercent(read, max) : read;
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

/** Artemis quiz results as an import table: a column per quiz, a row per login, cells in percent, converted with the target part's maximum (`planPoints`). */
export function artemisTable(quizzes: readonly ArtemisQuiz[], scores: readonly (readonly ArtemisScore[])[]): GradeTable {
  const rows = new Map<string, { name: string; cells: string[] }>();
  scores.forEach((list, column) => {
    for (const s of list) {
      const row = rows.get(s.login) ?? { name: s.name, cells: quizzes.map(() => '') };
      row.cells[column] = String(s.score);
      rows.set(s.login, row);
    }
  });
  return {
    columns: quizzes.map((q) => q.title),
    rows: [...rows].map(([login, r], i) => ({ line: i + 1, name: r.name, login, cells: r.cells, notes: [] })),
    max: quizzes.map((q) => q.max_points ?? undefined),
    percent: quizzes.map(() => true),
  };
}

/** The day an Artemis quiz was written: its start, else its due or release date. */
export const quizDate = (q: ArtemisQuiz): string => (q.start_date ?? q.due_date ?? q.release_date ?? '').slice(0, 10);

/** The part an Artemis quiz already fills, for a re-import. */
export const partOfQuiz = (parts: readonly CollectedPart[], host: string, courseId: number, quizId: number): CollectedPart | undefined =>
  parts.find((p) => p.artemis?.host === host && p.artemis.courseId === courseId && p.artemis.exerciseId === quizId);

/** A column's maximum: the table's `Max` row, else its highest score (none for a percent column: the teacher types it). */
export function columnMax(table: GradeTable, column: number): number | undefined {
  const given = table.max?.[column];
  if (given !== undefined || table.percent?.[column]) return given;
  const values = table.rows.map((r) => parseDecimal(r.cells[column] ?? '')).filter((v): v is number => v !== null);
  return values.length ? Math.max(...values) : undefined;
}
