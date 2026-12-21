/** Criterion sheets (issue #387, docs/dev/criterion_sheets.md): structure, results and team copies. Pure: no stores, Dexie or API, so the agent connector imports it too. */
import type { GradeEntryRecord, GradeTeam, RubricCell, RubricContent, RubricGrade, RubricRow, RubricSection, RubricTeamMode } from '#lib/db/schema';
import { round2 } from '#lib/utils/decimals';

/** The default first, as the editor lists them. */
export const RUBRIC_TEAM_MODES: readonly RubricTeamMode[] = ['commonDeviation', 'common', 'individual'];

/** The levels of a points sheet when none are set. */
export const DEFAULT_LEVELS: readonly number[] = [0, 1, 2, 3];

export const levelsOf = (content: Pick<RubricContent, 'levels'>): number[] => (content.levels?.length ? [...content.levels] : [...DEFAULT_LEVELS]);

export const gradeOf = (content: RubricContent, gradeId: string): RubricGrade | undefined => content.grades.find((g) => g.id === gradeId);

/** Every row of one grade, in print order. */
export const rowsOf = (grade: RubricGrade | undefined): RubricRow[] => grade?.sections.flatMap((s) => s.rows) ?? [];

/** Rows that count towards the result: criteria and scored comment rows. */
export const countsRow = (row: RubricRow): boolean => row.kind === 'criterion' || !!row.scored;

/** A row without a mode (and outside a section with one): given once for the group, changeable per student. */
export const DEFAULT_TEAM_MODE: RubricTeamMode = 'commonDeviation';

/** A section's mode wins over its rows'; absent everywhere = `DEFAULT_TEAM_MODE`. */
export const effectiveTeamMode = (section: Pick<RubricSection, 'teamMode'>, row: Pick<RubricRow, 'teamMode'>): RubricTeamMode => section.teamMode ?? row.teamMode ?? DEFAULT_TEAM_MODE;

/** The team mode of every row of a grade, by row id. */
export function teamModes(grade: RubricGrade | undefined): Map<string, RubricTeamMode> {
  return new Map(grade?.sections.flatMap((s) => s.rows.map((r) => [r.id, effectiveTeamMode(s, r)] as const)) ?? []);
}

const factorOf = (row: RubricRow): number => row.factor ?? 1;

/** The level that counts as full marks on a points row: its `maxLevel` when that is a level, else the highest level with a text, else the top level; higher levels are bonus. */
export function rowMaxLevel(content: Pick<RubricContent, 'levels'>, row: Pick<RubricRow, 'kind' | 'levelTexts' | 'maxLevel'>): number {
  const levels = levelsOf(content);
  if (row.maxLevel !== undefined && levels.includes(row.maxLevel)) return row.maxLevel;
  const filled = row.kind === 'criterion' ? levels.filter((_, i) => row.levelTexts?.[i]?.trim()) : [];
  return Math.max(0, ...(filled.length ? filled : levels));
}

/** The levels a points row can be given: up to full marks, and bonus levels above only where they have a text (an empty bonus cell is no field). */
export function usableLevels(content: Pick<RubricContent, 'levels'>, row: Pick<RubricRow, 'kind' | 'levelTexts' | 'maxLevel'>): number[] {
  const full = rowMaxLevel(content, row);
  return levelsOf(content).filter((level, i) => row.kind !== 'criterion' || level <= full || !!row.levelTexts?.[i]?.trim());
}

/** The most a row adds on a points grade: full marks × factor; 0 for deductions. */
export const rowMax = (content: Pick<RubricContent, 'levels'>, row: RubricRow): number => (countsRow(row) ? Math.max(0, factorOf(row)) * rowMaxLevel(content, row) : 0);

/** The most a student can get on a points grade without bonus levels: Σ `rowMax` (deductions do not raise it). */
export function rubricMax(content: RubricContent, gradeId: string): number {
  return rowsOf(gradeOf(content, gradeId)).reduce((sum, row) => sum + rowMax(content, row), 0);
}

/** A cell's value while it counts: a dormant one (kept after a sheet change, #437) counts nowhere. */
export const liveValue = (cell: RubricCell | undefined): number | undefined => (cell?.dormant || typeof cell?.value !== 'number' ? undefined : cell.value);

/** The result of one grade from the row values: points = Σ value × factor, never below 0; grades = weighted mean of the rows given. Null while no counting row has a value. */
export function rubricValue(content: RubricContent, gradeId: string, cells: Readonly<Record<string, RubricCell>> | undefined): number | null {
  const scored = rowsOf(gradeOf(content, gradeId)).filter((row) => countsRow(row) && liveValue(cells?.[row.id]) !== undefined);
  if (scored.length === 0) return null;
  const valueOf = (row: RubricRow) => liveValue(cells?.[row.id]) as number;
  if (content.mode === 'points') {
    const total = scored.reduce((sum, row) => sum + valueOf(row) * factorOf(row), 0);
    return Math.max(0, round2(total));
  }
  const weights = scored.reduce((sum, row) => sum + (row.weight ?? 1), 0);
  if (weights <= 0) return null;
  return round2(scored.reduce((sum, row) => sum + valueOf(row) * (row.weight ?? 1), 0) / weights);
}

/** Whether any row holds a value or a text. */
export const hasCells = (cells: Readonly<Record<string, RubricCell>> | undefined): boolean => Object.values(cells ?? {}).some((c) => c.value !== undefined || !!c.text);

/** *cells* with *rowIds* marked dormant. */
export function sleepCells(cells: Readonly<Record<string, RubricCell>>, rowIds: readonly string[]): Record<string, RubricCell> {
  const out = { ...cells };
  for (const id of rowIds) if (out[id]) out[id] = { ...out[id], dormant: true };
  return out;
}

/** Cells without empty rows, so a cleared row leaves nothing behind. */
export function compactCells(cells: Readonly<Record<string, RubricCell>>): Record<string, RubricCell> {
  return Object.fromEntries(Object.entries(cells).filter(([, c]) => c.value !== undefined || !!c.text));
}

/**
 * The criteria a member gets when the team scores *patch*: common rows always take the team's value, commonDeviation rows only while the member's row is still the team's copy (or empty), individual rows never.
 * Returns null when nothing changes for the member.
 */
export function teamCells(
  teamId: string,
  modes: ReadonlyMap<string, RubricTeamMode>,
  patch: Readonly<Record<string, RubricCell>>,
  current: Readonly<Record<string, RubricCell>> | undefined
): Record<string, RubricCell> | null {
  const next: Record<string, RubricCell> = { ...current };
  let changed = false;
  for (const [rowId, cell] of Object.entries(patch)) {
    const mode = modes.get(rowId) ?? DEFAULT_TEAM_MODE;
    const mine = current?.[rowId];
    if (mode === 'individual') continue;
    if (mode === 'commonDeviation' && mine && !mine.dormant && (mine.value !== undefined || mine.text) && mine.fromTeam !== teamId) continue;
    next[rowId] = { ...cell, fromTeam: teamId };
    changed = true;
  }
  return changed ? compactCells(next) : null;
}

/** The team's own values on an item: the copy any member still holds, per row. */
export function teamValues(team: GradeTeam, itemId: string, entries: readonly GradeEntryRecord[]): Record<string, RubricCell> {
  const out: Record<string, RubricCell> = {};
  for (const entry of entries) {
    if (entry.itemId !== itemId || !team.memberIds.includes(entry.studentId)) continue;
    for (const [rowId, cell] of Object.entries(entry.criteria ?? {})) {
      if (cell.fromTeam === team.id && !cell.dormant && !out[rowId]) out[rowId] = cell;
    }
  }
  return out;
}

const sameCell = (a: RubricCell | undefined, b: RubricCell | undefined) => a?.value === b?.value && (a?.text ?? '') === (b?.text ?? '');

/** A member's shared-but-changeable row against their group: still the group's copy, their own (empty group value or the same), or differing; a copy from a former group is never the group's. */
export function memberRowState(cell: RubricCell | undefined, groupCell: RubricCell | undefined, teamId: string): 'team' | 'own' | 'differs' {
  if (cell?.fromTeam === teamId) return 'team';
  return !groupCell || sameCell(cell, groupCell) ? 'own' : 'differs';
}

/** How far grading got: every counting row of every grade filled (or the result typed) = done, some = partly, none = open; null when no row counts. */
export type RubricProgress = 'done' | 'partly' | 'open';

/** *cellsOf* gives the rows of one item (null: the result was typed, so the item is done); *include* narrows the rows, e.g. a group's shared ones. */
export function rubricProgress(
  items: readonly { id: string; rubric?: { content: RubricContent; gradeId: string } }[],
  cellsOf: (itemId: string) => Readonly<Record<string, RubricCell>> | null | undefined,
  include: (mode: RubricTeamMode) => boolean = () => true
): RubricProgress | null {
  let filled = 0;
  let total = 0;
  for (const item of items) {
    if (!item.rubric) continue;
    const grade = gradeOf(item.rubric.content, item.rubric.gradeId);
    const modes = teamModes(grade);
    const rows = rowsOf(grade).filter((r) => countsRow(r) && include(modes.get(r.id) ?? DEFAULT_TEAM_MODE));
    const cells = cellsOf(item.id);
    total += rows.length;
    filled += cells === null ? rows.length : rows.filter((r) => liveValue(cells?.[r.id]) !== undefined).length;
  }
  if (total === 0) return null;
  if (filled === 0) return 'open';
  return filled >= total ? 'done' : 'partly';
}

/** Why a sheet's content is not usable, as a stable code; null when it is. */
export type RubricProblem = 'noGrades' | 'noRows' | 'duplicateId' | 'emptyTitle' | 'levels' | 'levelTexts' | 'weight';

const levelsBroken = (levels: readonly number[]) => levels.some((l, i) => !Number.isFinite(l) || (i > 0 && l <= levels[i - 1]));

function rowProblem(row: RubricRow, levelCount: number, weighted: boolean): RubricProblem | null {
  if (!row.title.trim()) return 'emptyTitle';
  // A zero or negative weight would push the weighted mean off the scale (#467); factors may be negative (deductions).
  if (weighted && row.weight !== undefined && !(row.weight > 0)) return 'weight';
  return (row.levelTexts?.length ?? 0) > levelCount ? 'levelTexts' : null;
}

function gradeProblem(grade: RubricGrade, fresh: (id: string) => boolean, levelCount: number, weighted: boolean): RubricProblem | null {
  if (!fresh(grade.id)) return 'duplicateId';
  if (!grade.title.trim()) return 'emptyTitle';
  if (rowsOf(grade).length === 0) return 'noRows';
  for (const section of grade.sections) {
    if (!fresh(section.id)) return 'duplicateId';
    for (const row of section.rows) {
      const problem = fresh(row.id) ? rowProblem(row, levelCount, weighted) : 'duplicateId';
      if (problem) return problem;
    }
  }
  return null;
}

export function validateRubric(content: RubricContent): RubricProblem | null {
  if (content.grades.length === 0) return 'noGrades';
  if (content.mode === 'points' && levelsBroken(levelsOf(content))) return 'levels';
  const ids = new Set<string>();
  const fresh = (id: string) => {
    if (!id || ids.has(id)) return false;
    ids.add(id);
    return true;
  };
  const levelCount = levelsOf(content).length;
  for (const grade of content.grades) {
    const problem = gradeProblem(grade, fresh, levelCount, content.mode === 'grades');
    if (problem) return problem;
  }
  return null;
}

/** A fresh, empty sheet. */
export function emptyRubric(mode: RubricContent['mode'], titles: { grade: string; section: string; row: string }, newId: () => string = () => crypto.randomUUID()): RubricContent {
  return {
    mode,
    levels: mode === 'points' ? [...DEFAULT_LEVELS] : undefined,
    grades: [{ id: newId(), title: titles.grade, sections: [{ id: newId(), title: titles.section, rows: [{ id: newId(), kind: 'criterion', title: titles.row }] }] }],
  };
}
