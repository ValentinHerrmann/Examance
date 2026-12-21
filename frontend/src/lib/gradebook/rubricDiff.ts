/** Selective resync of a sheet use with its library sheet (issue #437, docs/dev/criterion_sheets.md): what changed, the snapshot with only the chosen changes, and what that does to given grades. Pure. */
import type { CourseScale, GradeEntryRecord, GradeItemRecord, RubricCell, RubricContent, RubricGrade, RubricRow, RubricSection } from '#lib/db/schema';
import { levelsOf, rubricMax, sleepCells } from './rubrics';
import { rubricEntryValue } from './sheetUse';
import { plainCopy } from '#lib/utils/plainCopy';

export type RubricChangeKind =
  | 'mode' | 'levels' | 'intro' | 'showTeamModes'
  | 'gradeAdded' | 'gradeRemoved' | 'gradeRenamed' | 'gradeMoved'
  | 'sectionAdded' | 'sectionRemoved' | 'sectionChanged' | 'sectionMoved'
  | 'rowAdded' | 'rowRemoved' | 'rowChanged' | 'rowWeight' | 'rowMoved';

/** Row fields a `rowChanged` can name; weight and factor are a `rowWeight` of their own. */
export type RowField = 'title' | 'description' | 'levelTexts' | 'kind' | 'scored' | 'teamMode' | 'maxLevel';

export interface RubricChange {
  /** Stable within one diff: `<kind>:<id>`. */
  key: string;
  kind: RubricChangeKind;
  /** The grade it belongs to (absent for sheet-wide changes). */
  gradeId?: string;
  /** Title of the grade, section or row as the library has it (the snapshot's when removed). */
  title: string;
  fields?: RowField[];
  /** Weight or factor: before and after. */
  from?: number;
  to?: number;
  /** A `rowWeight` on a row whose weight was set for this use. */
  adjusted?: boolean;
}

const ROW_FIELDS: readonly RowField[] = ['title', 'description', 'levelTexts', 'kind', 'scored', 'teamMode', 'maxLevel'];
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
// JSON on purpose: drops `undefined` fields, and inputs may be Svelte proxies, which structuredClone rejects.
const weightOf = (content: RubricContent, row: RubricRow) => (content.mode === 'points' ? (row.factor ?? 1) : (row.weight ?? 1));

/** Ids of *b* that keep their relative order against *a* (longest common subsequence); the others moved. */
function keptOrder(a: readonly string[], b: readonly string[]): Set<string> {
  const common = new Set(a.filter((id) => b.includes(id)));
  const x = a.filter((id) => common.has(id));
  const y = b.filter((id) => common.has(id));
  const dp = Array.from({ length: x.length + 1 }, () => new Array<number>(y.length + 1).fill(0));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) dp[i][j] = x[i] === y[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const out = new Set<string>();
  for (let i = 0, j = 0; i < x.length && j < y.length; ) {
    if (x[i] === y[j]) { out.add(x[i]); i++; j++; }
    else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return out;
}

/** Where each row of a grade sits: section id and the row. */
const rowIndex = (grade: RubricGrade) => new Map(grade.sections.flatMap((s) => s.rows.map((r) => [r.id, { sectionId: s.id, row: r }] as const)));

const change = (kind: RubricChangeKind, id: string, gradeId: string, title: string, extra: Partial<RubricChange> = {}): RubricChange => ({ key: `${kind}:${id}`, kind, gradeId, title, ...extra });

function diffSections(snap: RubricGrade, lib: RubricGrade): RubricChange[] {
  const out: RubricChange[] = [];
  const snapSections = new Map(snap.sections.map((s) => [s.id, s]));
  const order = keptOrder(snap.sections.map((s) => s.id), lib.sections.map((s) => s.id));
  for (const s of lib.sections) {
    const old = snapSections.get(s.id);
    if (!old) out.push(change('sectionAdded', s.id, lib.id, s.title));
    else if (old.title !== s.title || old.teamMode !== s.teamMode) out.push(change('sectionChanged', s.id, lib.id, s.title));
    if (old && !order.has(s.id)) out.push(change('sectionMoved', s.id, lib.id, s.title));
  }
  for (const s of snap.sections) if (!lib.sections.some((x) => x.id === s.id)) out.push(change('sectionRemoved', s.id, lib.id, s.title));
  return out;
}

interface RowContext { gradeId: string; snapContent: RubricContent; libContent: RubricContent; adjusted: ReadonlySet<string> }

/** The changes of one row found in both versions; *moved* when its section or relative order changed. */
function diffRow(old: RubricRow, row: RubricRow, moved: boolean, ctx: RowContext): RubricChange[] {
  const out: RubricChange[] = [];
  const fields = ROW_FIELDS.filter((f) => !same(old[f], row[f]));
  if (fields.length) out.push(change('rowChanged', row.id, ctx.gradeId, row.title, { fields }));
  const from = weightOf(ctx.snapContent, old);
  const to = weightOf(ctx.libContent, row);
  if (ctx.snapContent.mode === ctx.libContent.mode && from !== to) out.push(change('rowWeight', row.id, ctx.gradeId, row.title, { from, to, adjusted: ctx.adjusted.has(row.id) }));
  if (moved) out.push(change('rowMoved', row.id, ctx.gradeId, row.title));
  return out;
}

function diffRows(snap: RubricGrade, lib: RubricGrade, ctx: RowContext): RubricChange[] {
  const out: RubricChange[] = [];
  const snapRows = rowIndex(snap);
  const libRows = rowIndex(lib);
  for (const s of lib.sections) {
    const order = keptOrder(snap.sections.find((x) => x.id === s.id)?.rows.map((r) => r.id) ?? [], s.rows.map((r) => r.id));
    for (const row of s.rows) {
      const old = snapRows.get(row.id);
      if (old) out.push(...diffRow(old.row, row, old.sectionId !== s.id || !order.has(row.id), ctx));
      else out.push(change('rowAdded', row.id, ctx.gradeId, row.title));
    }
  }
  for (const [id, { row }] of snapRows) if (!libRows.has(id)) out.push(change('rowRemoved', id, ctx.gradeId, row.title));
  return out;
}

function diffGrade(snap: RubricGrade, lib: RubricGrade, ctx: RowContext): RubricChange[] {
  const renamed = snap.title === lib.title ? [] : [change('gradeRenamed', lib.id, lib.id, lib.title)];
  return [...renamed, ...diffSections(snap, lib), ...diffRows(snap, lib, ctx)];
}

/** Every difference from a use's snapshot to the library sheet, grades matched by id; rows and sections are matched within their grade. */
export function diffRubric(snapshot: RubricContent, library: RubricContent, adjusted: readonly string[] = []): RubricChange[] {
  return [...diffSheetFields(snapshot, library), ...diffGrades(snapshot, library, new Set(adjusted))];
}

/** Sheet-wide differences: mode, point levels, intro and the team-mode switch. */
function diffSheetFields(snapshot: RubricContent, library: RubricContent): RubricChange[] {
  const out: RubricChange[] = [];
  if (snapshot.mode !== library.mode) out.push({ key: 'mode:', kind: 'mode', title: library.mode });
  if (snapshot.mode === library.mode && library.mode === 'points' && !same(levelsOf(snapshot), levelsOf(library))) out.push({ key: 'levels:', kind: 'levels', title: levelsOf(library).join(', ') });
  if ((snapshot.intro ?? '') !== (library.intro ?? '')) out.push({ key: 'intro:', kind: 'intro', title: library.intro ?? '' });
  if ((snapshot.showTeamModes ?? true) !== (library.showTeamModes ?? true)) out.push({ key: 'showTeamModes:', kind: 'showTeamModes', title: '' });
  return out;
}

/** Grades added, changed, moved or removed, matched by id. */
function diffGrades(snapshot: RubricContent, library: RubricContent, kept: ReadonlySet<string>): RubricChange[] {
  const out: RubricChange[] = [];
  for (const grade of library.grades) {
    const old = snapshot.grades.find((g) => g.id === grade.id);
    if (!old) out.push({ key: `gradeAdded:${grade.id}`, kind: 'gradeAdded', gradeId: grade.id, title: grade.title });
    else out.push(...diffGrade(old, grade, { gradeId: grade.id, snapContent: snapshot, libContent: library, adjusted: kept }));
  }
  const order = keptOrder(snapshot.grades.map((g) => g.id), library.grades.map((g) => g.id));
  for (const grade of library.grades) if (snapshot.grades.some((g) => g.id === grade.id) && !order.has(grade.id)) out.push({ key: `gradeMoved:${grade.id}`, kind: 'gradeMoved', gradeId: grade.id, title: grade.title });
  for (const grade of snapshot.grades) if (!library.grades.some((g) => g.id === grade.id)) out.push({ key: `gradeRemoved:${grade.id}`, kind: 'gradeRemoved', gradeId: grade.id, title: grade.title });
  return out;
}

/** The changes ticked at first: all but weights set for this use. */
export const defaultSelection = (changes: readonly RubricChange[]): Set<string> => new Set(changes.filter((c) => !c.adjusted).map((c) => c.key));

/** Inserts *item* into *list* after the nearest item that precedes it in *order* and is already in *list* (else first). */
function insertByOrder<T extends { id: string }>(list: T[], item: T, order: readonly string[]): void {
  const at = order.indexOf(item.id);
  for (let i = at - 1; i >= 0; i--) {
    const idx = list.findIndex((x) => x.id === order[i]);
    if (idx >= 0) {
      list.splice(idx + 1, 0, item);
      return;
    }
  }
  list.unshift(item);
}

function mergeSections(grade: RubricGrade, lib: RubricGrade, picked: (key: string) => boolean, snapRowIds: ReadonlySet<string>): void {
  const libSection = new Map(lib.sections.map((s) => [s.id, s]));
  grade.sections = grade.sections.filter((s) => libSection.has(s.id) || !picked(`sectionRemoved:${s.id}`));
  for (const s of grade.sections) {
    const from = libSection.get(s.id);
    if (!from || !picked(`sectionChanged:${s.id}`)) continue;
    s.title = from.title;
    if (from.teamMode) s.teamMode = from.teamMode;
    else delete s.teamMode;
  }
  const order = lib.sections.map((s) => s.id);
  for (const s of lib.sections) {
    const idx = grade.sections.findIndex((x) => x.id === s.id);
    if (idx >= 0 && picked(`sectionMoved:${s.id}`)) insertByOrder(grade.sections, grade.sections.splice(idx, 1)[0], order);
    // Only the new rows: a row that was elsewhere comes with its own move.
    if (idx < 0 && picked(`sectionAdded:${s.id}`)) insertByOrder(grade.sections, { ...plainCopy(s), rows: plainCopy(s.rows.filter((r) => !snapRowIds.has(r.id))) } as RubricSection, order);
  }
}

/** One row found in both versions, with its chosen changes; moved into *target* when its move is chosen. */
function mergeRow(grade: RubricGrade, row: RubricRow, target: RubricSection | undefined, order: readonly string[], points: boolean, picked: (key: string) => boolean): void {
  const home = grade.sections.find((s) => s.rows.some((r) => r.id === row.id));
  const current = home?.rows.find((r) => r.id === row.id);
  if (!home || !current) return;
  if (picked(`rowChanged:${row.id}`)) for (const f of ROW_FIELDS) setField(current, f, row[f]);
  if (picked(`rowWeight:${row.id}`)) setField(current, points ? 'factor' : 'weight', points ? row.factor : row.weight);
  if (picked(`rowMoved:${row.id}`) && target) {
    home.rows = home.rows.filter((r) => r.id !== row.id);
    insertByOrder(target.rows, current, order);
  }
}

function mergeGrade(snap: RubricGrade, lib: RubricGrade, libContent: RubricContent, picked: (key: string) => boolean): RubricGrade {
  const grade: RubricGrade = { ...plainCopy(snap), title: picked(`gradeRenamed:${lib.id}`) ? lib.title : snap.title };
  const libRows = rowIndex(lib);
  const snapRowIds = new Set(rowIndex(snap).keys());
  mergeSections(grade, lib, picked, snapRowIds);
  for (const s of grade.sections) s.rows = s.rows.filter((r) => libRows.has(r.id) || !picked(`rowRemoved:${r.id}`));
  for (const [rowId, { sectionId, row }] of libRows) {
    const order = lib.sections.find((s) => s.id === sectionId)?.rows.map((r) => r.id) ?? [];
    const target = grade.sections.find((s) => s.id === sectionId);
    if (snapRowIds.has(rowId)) mergeRow(grade, row, target, order, libContent.mode === 'points', picked);
    else if (picked(`rowAdded:${rowId}`) && target && !target.rows.some((r) => r.id === rowId)) insertByOrder(target.rows, plainCopy(row), order);
  }
  return grade;
}

function setField<K extends keyof RubricRow>(row: RubricRow, field: K, value: RubricRow[K]): void {
  if (value === undefined) delete row[field];
  else row[field] = plainCopy(value);
}

/** Applies the chosen sheet-wide changes of `diffSheetFields` (all but the mode). */
function mergeSheetFields(out: RubricContent, library: RubricContent, picked: (key: string) => boolean): void {
  if (picked('levels:')) out.levels = plainCopy(library.levels);
  if (picked('intro:')) {
    if (library.intro) out.intro = library.intro;
    else delete out.intro;
  }
  if (picked('showTeamModes:')) {
    if (library.showTeamModes === false) out.showTeamModes = false;
    else delete out.showTeamModes;
  }
}

/** The snapshot with only the *selected* changes of `diffRubric`; a mode switch takes the whole library sheet. */
export function mergeRubric(snapshot: RubricContent, library: RubricContent, selected: ReadonlySet<string>): RubricContent {
  if (snapshot.mode !== library.mode && selected.has('mode:')) return plainCopy(library);
  const picked = (key: string) => selected.has(key);
  const out: RubricContent = plainCopy(snapshot);
  mergeSheetFields(out, library, picked);
  const libOrder = library.grades.map((g) => g.id);
  out.grades = snapshot.grades
    .filter((g) => library.grades.some((l) => l.id === g.id) || !picked(`gradeRemoved:${g.id}`))
    .map((g) => {
      const lib = library.grades.find((l) => l.id === g.id);
      return lib ? mergeGrade(g, lib, library, picked) : plainCopy(g);
    });
  for (const g of library.grades) {
    const idx = out.grades.findIndex((x) => x.id === g.id);
    if (idx >= 0 && picked(`gradeMoved:${g.id}`)) insertByOrder(out.grades, out.grades.splice(idx, 1)[0], libOrder);
  }
  for (const g of library.grades) if (!out.grades.some((x) => x.id === g.id) && picked(`gradeAdded:${g.id}`)) insertByOrder(out.grades, plainCopy(g), libOrder);
  return out;
}

/** Why a student's grading on a column stops counting. */
export type LossReason = 'column' | 'row' | 'level' | 'mode';

export interface ResyncLoss {
  itemId: string;
  studentId: string;
  reason: LossReason;
  /** Rows concerned (empty for a whole column). */
  rowIds: string[];
}

export interface ResyncImpact {
  /** Grading that stops counting: a column's grades go to the trash, cells stay dormant. */
  lost: ResyncLoss[];
  /** Per column and student the rows to mark dormant. */
  dormant: Map<string, Map<string, string[]>>;
  /** Results that change (entries without a typed result). */
  changed: { itemId: string; studentId: string; from: number | undefined; to: number | undefined }[];
}

const filled = (cell: RubricCell) => !cell.dormant && (cell.value !== undefined || !!cell.text);

/** Why one filled cell stops counting under *content*, or null. */
function cellLoss(rowId: string, cell: RubricCell, rows: ReadonlySet<string>, modeSwitch: boolean, content: RubricContent): LossReason | null {
  if (!rows.has(rowId)) return 'row';
  if (typeof cell.value !== 'number') return null;
  if (modeSwitch) return 'mode';
  return content.mode === 'points' && !levelsOf(content).includes(cell.value) ? 'level' : null;
}

/** One grade's losses by reason. */
function entryLosses(entry: GradeEntryRecord, rows: ReadonlySet<string>, modeSwitch: boolean, content: RubricContent): Map<LossReason, string[]> {
  const out = new Map<LossReason, string[]>();
  for (const [rowId, cell] of Object.entries(entry.criteria ?? {})) {
    const reason = filled(cell) ? cellLoss(rowId, cell, rows, modeSwitch, content) : null;
    if (reason) out.set(reason, [...(out.get(reason) ?? []), rowId]);
  }
  return out;
}

const hasGrade = (e: GradeEntryRecord) => e.value !== undefined || Object.values(e.criteria ?? {}).some(filled);

/** What putting *content* on the use's *items* does to *entries* (results as whole grades on the course *scale*): columns of grades no longer in it, rows gone, levels gone, a mode switch. */
export function resyncImpact(items: readonly GradeItemRecord[], entries: readonly GradeEntryRecord[], content: RubricContent, scale: CourseScale | undefined): ResyncImpact {
  const impact: ResyncImpact = { lost: [], dormant: new Map(), changed: [] };
  for (const item of items) {
    const old = item.rubric;
    if (!old) continue;
    const mine = entries.filter((e) => e.itemId === item.id);
    const grade = content.grades.find((g) => g.id === old.gradeId);
    if (grade) columnImpact(impact, item, mine, content, new Set(rowIndex(grade).keys()), scale);
    else for (const e of mine.filter(hasGrade)) impact.lost.push({ itemId: item.id, studentId: e.studentId, reason: 'column', rowIds: [] });
  }
  return impact;
}

function columnImpact(impact: ResyncImpact, item: GradeItemRecord, entries: readonly GradeEntryRecord[], content: RubricContent, rows: ReadonlySet<string>, scale: CourseScale | undefined): void {
  const old = item.rubric as NonNullable<GradeItemRecord['rubric']>;
  const modeSwitch = old.content.mode !== content.mode;
  const next: GradeItemRecord = { ...item, rubric: { ...old, content } };
  for (const e of entries) {
    const losses = entryLosses(e, rows, modeSwitch, content);
    const toSleep: string[] = [];
    for (const [reason, rowIds] of losses) {
      impact.lost.push({ itemId: item.id, studentId: e.studentId, reason, rowIds });
      if (reason !== 'row') toSleep.push(...rowIds);
    }
    if (toSleep.length) {
      const forItem = impact.dormant.get(item.id) ?? new Map<string, string[]>();
      forItem.set(e.studentId, toSleep);
      impact.dormant.set(item.id, forItem);
    }
    if (e.override || !e.criteria) continue;
    const to = rubricEntryValue(next, sleepCells(e.criteria, toSleep), undefined, scale);
    if (to !== e.value) impact.changed.push({ itemId: item.id, studentId: e.studentId, from: e.value, to });
  }
}

/** Each column of a use with the weights (grades) or factors (points) in *weights* set for this use (#437): rows named become `adjusted`, points columns follow with their maximum. */
export function withRowWeights(items: readonly GradeItemRecord[], weights: Readonly<Record<string, number>>, reset: readonly string[] = [], library?: RubricContent): GradeItemRecord[] {
  return items.map((item) => {
    if (!item.rubric) return item;
    const content = plainCopy(item.rubric.content);
    const points = content.mode === 'points';
    const libRows = library ? new Map(library.grades.flatMap((g) => g.sections.flatMap((s) => s.rows.map((r) => [r.id, r] as const)))) : new Map<string, RubricRow>();
    for (const row of content.grades.flatMap((g) => g.sections.flatMap((s) => s.rows))) {
      const field = points ? 'factor' : 'weight';
      if (row.id in weights) setField(row, field, weights[row.id] === 1 ? undefined : weights[row.id]);
      else if (reset.includes(row.id) && libRows.has(row.id)) setField(row, field, libRows.get(row.id)?.[field]);
    }
    const adjusted = [...new Set([...(item.rubric.adjusted ?? []).filter((id) => !reset.includes(id)), ...Object.keys(weights)])];
    const { adjusted: _old, ...rest } = item.rubric;
    return {
      ...item,
      rubric: { ...rest, content, ...(adjusted.length ? { adjusted } : {}) },
      maxPoints: points ? rubricMax(content, item.rubric.gradeId) : item.maxPoints,
    };
  });
}

/** The current weight (grades) or factor (points) of a row as `withRowWeights` takes it. */
export const rowWeight = (content: RubricContent, row: RubricRow): number => weightOf(content, row);
