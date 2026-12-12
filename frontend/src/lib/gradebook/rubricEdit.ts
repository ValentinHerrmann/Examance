/** Piecewise edits of a criterion sheet's content (issue #440): the agent connector changes a part without resending the whole sheet. Pure; validate the result with `validateRubric`. */
import type { RubricContent, RubricGrade, RubricRow, RubricSection, RubricTeamMode } from '#lib/db/schema';
import { DEFAULT_LEVELS } from './rubrics';

/** A row's fields; on `updateRow` a `null` clears an optional field. */
export type RubricRowFields = Partial<{ [K in keyof Omit<RubricRow, 'id'>]: RubricRow[K] | null }>;

export type RubricOp =
  | { op: 'setMode'; mode: RubricContent['mode'] }
  | { op: 'setLevels'; levels: number[] }
  | { op: 'setIntro'; intro: string }
  | { op: 'setShowTeamModes'; show: boolean }
  | { op: 'addGrade'; title: string; id?: string; index?: number }
  | { op: 'updateGrade'; gradeId: string; title: string }
  | { op: 'removeGrade'; gradeId: string }
  | { op: 'addSection'; gradeId: string; title: string; id?: string; teamMode?: RubricTeamMode; index?: number }
  | { op: 'updateSection'; sectionId: string; title?: string; teamMode?: RubricTeamMode | null }
  | { op: 'removeSection'; sectionId: string }
  | { op: 'addRow'; sectionId: string; row: Omit<RubricRow, 'id'> & { id?: string }; index?: number }
  | { op: 'updateRow'; rowId: string; fields: RubricRowFields }
  | { op: 'removeRow'; rowId: string }
  | { op: 'move'; id: string; index: number; toParentId?: string };

/** A part the sheet does not hold, or a move the structure cannot take. */
export class RubricEditError extends Error {}

interface Found<T> {
  list: T[];
  index: number;
}

function findGrade(content: RubricContent, id: string): Found<RubricGrade> | null {
  const index = content.grades.findIndex((g) => g.id === id);
  return index < 0 ? null : { list: content.grades, index };
}

function findSection(content: RubricContent, id: string): Found<RubricSection> | null {
  for (const grade of content.grades) {
    const index = grade.sections.findIndex((s) => s.id === id);
    if (index >= 0) return { list: grade.sections, index };
  }
  return null;
}

function findRow(content: RubricContent, id: string): Found<RubricRow> | null {
  for (const section of content.grades.flatMap((g) => g.sections)) {
    const index = section.rows.findIndex((r) => r.id === id);
    if (index >= 0) return { list: section.rows, index };
  }
  return null;
}

function need<T>(found: T | null, kind: string, id: string): T {
  if (!found) throw new RubricEditError(`no ${kind} with id "${id}"`);
  return found;
}

/** Inserts at *index* (clamped; absent = at the end). */
function insert<T>(list: T[], item: T, index?: number): void {
  const at = index === undefined ? list.length : Math.max(0, Math.min(index, list.length));
  list.splice(at, 0, item);
}

function setOptional<T extends object, K extends keyof T>(target: T, key: K, value: T[K] | null | undefined): void {
  if (value === undefined) return;
  if (value === null) delete target[key];
  else target[key] = value;
}

function updateRow(row: RubricRow, fields: RubricRowFields): void {
  for (const key of Object.keys(fields) as (keyof RubricRowFields)[]) {
    const value = fields[key];
    if ((key === 'title' || key === 'kind') && value === null) throw new RubricEditError(`a row's ${key} cannot be cleared`);
    setOptional(row as unknown as Record<string, unknown>, key, value as unknown);
  }
  if (row.kind === 'criterion') delete row.scored;
}

/** Moves a grade, section or row to *index*, a section or row optionally into another grade or section. */
function move(content: RubricContent, id: string, index: number, toParentId?: string): void {
  const grade = findGrade(content, id);
  if (grade) {
    if (toParentId) throw new RubricEditError('a grade has no parent to move into');
    const [item] = grade.list.splice(grade.index, 1);
    insert(grade.list, item, index);
    return;
  }
  const section = findSection(content, id);
  if (section) {
    const target = toParentId ? need(findGrade(content, toParentId), 'grade', toParentId) : null;
    const [item] = section.list.splice(section.index, 1);
    insert(target ? target.list[target.index].sections : section.list, item, index);
    return;
  }
  const row = need(findRow(content, id), 'grade, section or row', id);
  const target = toParentId ? need(findSection(content, toParentId), 'section', toParentId) : null;
  const [item] = row.list.splice(row.index, 1);
  insert(target ? target.list[target.index].rows : row.list, item, index);
}

type OpOf<K extends RubricOp['op']> = Extract<RubricOp, { op: K }>;
type Handlers = { [K in RubricOp['op']]: (content: RubricContent, op: OpOf<K>, newId: () => string) => void };

/** One handler per op, so each stays small. */
const HANDLERS: Handlers = {
  setMode: (content, op) => {
    content.mode = op.mode;
    if (op.mode === 'points') content.levels = content.levels?.length ? content.levels : [...DEFAULT_LEVELS];
    else delete content.levels;
  },
  setLevels: (content, op) => {
    if (content.mode !== 'points') throw new RubricEditError('levels exist only in points mode');
    content.levels = [...op.levels];
  },
  setIntro: (content, op) => setOptional(content, 'intro', op.intro.trim() ? op.intro : null),
  setShowTeamModes: (content, op) => setOptional(content, 'showTeamModes', op.show ? null : false),
  addGrade: (content, op, newId) => insert(content.grades, { id: op.id ?? newId(), title: op.title, sections: [] }, op.index),
  updateGrade: (content, op) => {
    const g = need(findGrade(content, op.gradeId), 'grade', op.gradeId);
    g.list[g.index].title = op.title;
  },
  removeGrade: (content, op) => {
    const g = need(findGrade(content, op.gradeId), 'grade', op.gradeId);
    g.list.splice(g.index, 1);
  },
  addSection: (content, op, newId) => {
    const g = need(findGrade(content, op.gradeId), 'grade', op.gradeId);
    const section: RubricSection = { id: op.id ?? newId(), title: op.title, rows: [] };
    if (op.teamMode) section.teamMode = op.teamMode;
    insert(g.list[g.index].sections, section, op.index);
  },
  updateSection: (content, op) => {
    const s = need(findSection(content, op.sectionId), 'section', op.sectionId);
    const section = s.list[s.index];
    if (op.title !== undefined) section.title = op.title;
    setOptional(section, 'teamMode', op.teamMode);
  },
  removeSection: (content, op) => {
    const s = need(findSection(content, op.sectionId), 'section', op.sectionId);
    s.list.splice(s.index, 1);
  },
  addRow: (content, op, newId) => {
    const s = need(findSection(content, op.sectionId), 'section', op.sectionId);
    const row: RubricRow = { ...op.row, id: op.row.id ?? newId() };
    if (row.kind === 'criterion') delete row.scored;
    insert(s.list[s.index].rows, row, op.index);
  },
  updateRow: (content, op) => {
    const r = need(findRow(content, op.rowId), 'row', op.rowId);
    updateRow(r.list[r.index], op.fields);
  },
  removeRow: (content, op) => {
    const r = need(findRow(content, op.rowId), 'row', op.rowId);
    r.list.splice(r.index, 1);
  },
  move: (content, op) => move(content, op.id, op.index, op.toParentId),
};

function applyOne(content: RubricContent, op: RubricOp, newId: () => string): void {
  const handler = HANDLERS[op.op] as (content: RubricContent, op: RubricOp, newId: () => string) => void;
  if (!handler) throw new RubricEditError(`unknown op "${op.op}"`);
  handler(content, op, newId);
}

/** *content* with *ops* applied in order; throws `RubricEditError` naming the first op that fails. */
export function applyRubricOps(content: RubricContent, ops: readonly RubricOp[], newId: () => string = () => crypto.randomUUID()): RubricContent {
  const next = structuredClone(content);
  ops.forEach((op, i) => {
    try {
      applyOne(next, op, newId);
    } catch (err: unknown) {
      if (err instanceof RubricEditError) throw new RubricEditError(`op ${i + 1} (${op.op}): ${err.message}`);
      throw err;
    }
  });
  return next;
}
