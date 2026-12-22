/** Grades from a list (issue #375, docs/dev/gradebook.md): free text, a CSV or tab/`;` table, a Mebis grading worksheet or an Artemis score export (issue #443), read into columns of cells and matched to a course's students. Pure: the dialog passes in the scheme, members and grades. */

import type { GradeEntryRecord, GradeItemRecord, GradingScheme } from '#lib/db/schema';
import type { CourseMember } from '#lib/courses/courseRoster';
import { nameKey, parseCsv } from '#lib/lms/contacts';
import { parseRosterLines } from '#lib/utils/rosterLines';
import { parseDecimal } from '#lib/utils/parseDecimal';
import { itemScale, parseGradeInput, type Mark } from './scales';

export interface ImportRow {
  /** 1-based line of the list, the key of a hand-picked student. */
  line: number;
  name: string;
  number?: number;
  /** An LMS login (Artemis `Username`), matched before the name. */
  login?: string;
  /** One cell per column, `''` when the row has none. */
  cells: string[];
  notes: string[];
}

export interface GradeTable {
  /** The header's title of each grade column; `''` for a list without a header. */
  columns: string[];
  rows: ImportRow[];
  /** Per column, the maximum a `Max` row below the students names (Artemis); undefined without one. */
  max?: (number | undefined)[];
  /** Per column, whether cells are percent of the maximum rather than points (Artemis API). */
  percent?: boolean[];
}

const NUMBER_HEAD = /^(nr\.?|#|no\.?|number|nummer)$/i;
const NAME_HEAD = /^(name|schüler([:/*]?in(nen)?)?|student|vollständiger name|full name)$/i;
const LAST_HEAD = /^(nachname|last ?name|surname)$/i;
const FIRST_HEAD = /^(vorname|first ?name)$/i;
const NOTE_HEAD = /^(notiz|bemerkung|kommentar|note text|comment|feedback( als kommentar)?)$/i;
const LOGIN_HEAD = /^(username|user ?name|benutzername|login)$/i;
/** Columns that look like grades but are not one: Mebis' maximum and ids. */
const SKIP_HEAD = /bestmögliche|maximum|max\.?$|^id$|teilnehmer|identifier|kennung/i;
/** Artemis' sums (`Quiz Points`, `Overall Course Score`), skipped only in an Artemis export (a `Username` column), so a teacher's "Lab points" column stays. */
const ARTEMIS_SUM_HEAD = /\b(points|score)$|^overall /i;
/** A cell for "took no part" (Artemis writes `-`): read as empty. */
const NO_SCORE = /^[-–—]$/;
/** Rows under the students in an Artemis export; `Max` holds each column's maximum. */
const MAX_ROW = /^(max|maximum)$/i;
const SUMMARY_ROW = /^(average|durchschnitt|mittelwert|number of .*|anzahl .*)$/i;
const NUMBER_CELL = /^\d{1,3}\.?$/;
const GRADE_CELL = /^[1-6]\s*[+\-−–]?$/;

/** What counts as a grade cell: the scheme's symbols and numbers up to *maxNumber* (15, or an item's raw maximum). */
export interface GradeShape {
  symbols: readonly string[];
  maxNumber: number;
}

const DEFAULT_SHAPE: GradeShape = { symbols: [], maxNumber: 15 };

/** Whether a cell reads as a grade on some scale: 1–6 with a tendency, a number up to the shape's maximum, or one of the scheme's symbols. */
export function looksLikeGrade(cell: string, shape: GradeShape = DEFAULT_SHAPE): boolean {
  const text = scoreCell(cell);
  if (!text) return false;
  if (GRADE_CELL.test(text) || shape.symbols.includes(text)) return true;
  const n = parseDecimal(text);
  return n !== null && n >= 0 && n <= shape.maxNumber;
}

/** A cell as read: trimmed, and empty for "took no part". */
const scoreCell = (cell: string | undefined): string => {
  const text = (cell ?? '').trim();
  return NO_SCORE.test(text) ? '' : text;
};

type Roles = { number?: number; name?: number; last?: number; first?: number; login?: number; grades: number[]; notes: Map<number, number> };

/** Column roles from a header row; null when the row names no name column, so it is no header. */
function headerRoles(header: string[], body: string[][], shape: GradeShape): Roles | null {
  const find = (re: RegExp) => header.findIndex((h) => re.test(h.trim()));
  const roles: Roles = { grades: [], notes: new Map() };
  const name = find(NAME_HEAD);
  const last = find(LAST_HEAD);
  const first = find(FIRST_HEAD);
  if (name >= 0) roles.name = name;
  else if (last >= 0 && first >= 0) Object.assign(roles, { last, first });
  else return null;
  const number = find(NUMBER_HEAD);
  if (number >= 0) roles.number = number;
  const login = find(LOGIN_HEAD);
  if (login >= 0) roles.login = login;
  const taken = new Set([roles.name, roles.last, roles.first, roles.number, roles.login].filter((i): i is number => i !== undefined));
  header.forEach((title, i) => {
    if (taken.has(i)) return;
    if (NOTE_HEAD.test(title.trim())) {
      const owner = roles.grades.at(-1);
      if (owner !== undefined && !roles.notes.has(owner)) roles.notes.set(owner, i);
      return;
    }
    const cells = body.filter((row) => !isSummaryRow(row, roles)).map((row) => scoreCell(row[i])).filter(Boolean);
    const skip = SKIP_HEAD.test(title) || (roles.login !== undefined && ARTEMIS_SUM_HEAD.test(title));
    if (!skip && cells.length > 0 && cells.every((c) => looksLikeGrade(c, shape))) roles.grades.push(i);
  });
  return roles;
}

function isSummaryRow(row: readonly string[], roles: Pick<Roles, 'name' | 'last'>): boolean {
  const first = (row[roles.name ?? roles.last ?? 0] ?? '').trim();
  return MAX_ROW.test(first) || SUMMARY_ROW.test(first);
}

function tableFromRoles(header: string[], body: string[][], roles: Roles, firstLine: number): GradeTable {
  const maxRow = body.find((row) => MAX_ROW.test((row[roles.name ?? roles.last!] ?? '').trim()));
  const rows = body.flatMap((row, i): ImportRow[] => {
    if (isSummaryRow(row, roles)) return [];
    const name = roles.name === undefined ? `${row[roles.last!] ?? ''}, ${row[roles.first!] ?? ''}`.replace(/^,\s*|,\s*$/g, '').trim() : (row[roles.name] ?? '').trim();
    if (!name) return [];
    const number = roles.number === undefined ? undefined : Number.parseInt(row[roles.number] ?? '', 10);
    const login = roles.login === undefined ? '' : (row[roles.login] ?? '').trim();
    return [{ line: firstLine + i, name, number: Number.isFinite(number) ? number : undefined, ...(login ? { login } : {}), cells: roles.grades.map((g) => scoreCell(row[g])), notes: roles.grades.map((g) => (roles.notes.has(g) ? (row[roles.notes.get(g)!] ?? '').trim() : '')) }];
  });
  const table: GradeTable = { columns: roles.grades.map((g) => header[g].trim()), rows };
  if (maxRow) table.max = roles.grades.map((g) => parseDecimal(maxRow[g]) ?? undefined);
  return table;
}

/** A headerless table: an optional number column, the name, then grade cells. */
function tableWithoutHeader(cells: string[][]): GradeTable {
  const rows = cells.flatMap((row, i): ImportRow[] => {
    const numbered = row.length > 1 && NUMBER_CELL.test(row[0]);
    const [name, ...grades] = numbered ? row.slice(1) : row;
    if (!name?.trim()) return [];
    return [{ line: i + 1, name: name.trim(), number: numbered ? Number.parseInt(row[0], 10) : undefined, cells: grades.map((c) => c.trim()), notes: grades.map(() => '') }];
  });
  return padded(rows);
}

/** Free text, one student per line: an optional number, the name (commas allowed), then the grades at the end. */
function freeText(text: string, shape: GradeShape): GradeTable {
  const lines = text.split(/\r?\n/);
  const rows = lines.flatMap((line, i): ImportRow[] => {
    const tokens = line.trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    const number = tokens.length > 1 && NUMBER_CELL.test(tokens[0]) ? Number.parseInt(tokens.shift()!, 10) : undefined;
    const grades: string[] = [];
    while (tokens.length > 1 && looksLikeGrade(tokens.at(-1)!, shape)) grades.unshift(tokens.pop()!);
    const name = tokens.join(' ').replace(/[,;:]$/, '').trim();
    return name ? [{ line: i + 1, name, number, cells: grades, notes: grades.map(() => '') }] : [];
  });
  return padded(rows);
}

function padded(rows: ImportRow[]): GradeTable {
  const width = Math.max(0, ...rows.map((r) => r.cells.length));
  for (const r of rows) {
    while (r.cells.length < width) r.cells.push('');
    while (r.notes.length < width) r.notes.push('');
  }
  return { columns: Array.from({ length: width }, () => ''), rows };
}

/** Reads a pasted or uploaded list; a header row is recognised by its name column, tabs and `;` split a headerless table, anything else is free text. */
export function parseGradeTable(text: string, shape: GradeShape = DEFAULT_SHAPE): GradeTable {
  const clean = text.replace(/^\uFEFF/, '');
  if (!clean.trim()) return { columns: [], rows: [] };
  const firstLine = clean.split(/\r?\n/, 1)[0];
  const cells = firstLine.includes('\t') ? parseRosterLines(clean, /\t/) : parseCsv(clean);
  const [header, ...body] = cells;
  const roles = header ? headerRoles(header, body, shape) : null;
  if (roles) return tableFromRoles(header, body, roles, 2);
  if (firstLine.includes('\t') || firstLine.includes(';')) return tableWithoutHeader(firstLine.includes('\t') ? cells : parseRosterLines(clean, /;/));
  return freeText(clean, shape);
}

export interface RowMatch {
  row: ImportRow;
  /** Null: not matched (or skipped by hand). */
  studentId: string | null;
  /** Students the row could be: several for an ambiguous name. */
  candidates: string[];
  picked: boolean;
}

/** A hand pick per line: a student id, or null to skip the row. */
export type Picks = ReadonlyMap<number, string | null>;

/** Pairs rows with members: a hand pick first, then the LMS login, then the order-free name (with a number, the class-list number must agree too); a student two rows claim stays open for both, a pick of a student another row holds is dropped. */
export function matchRows(rows: readonly ImportRow[], members: readonly CourseMember[], picks: Picks = new Map()): RowMatch[] {
  const auto = rows.map((row): RowMatch => {
    if (picks.has(row.line)) return { row, studentId: picks.get(row.line) ?? null, candidates: [], picked: true };
    const login = row.login?.toLowerCase();
    const byLogin = login ? members.filter((m) => m.student.artemisLogin?.toLowerCase() === login) : [];
    if (byLogin.length === 1) return { row, studentId: byLogin[0].student.id, candidates: [byLogin[0].student.id], picked: false };
    const key = nameKey(row.name);
    const byName = members.filter((m) => nameKey(m.student.studentName) === key);
    // A number only counts when the name agrees: a shifted class list must not hand a grade to the wrong student.
    const hits = row.number === undefined ? byName : byName.filter((m) => m.enrolment.classPosition === row.number);
    return { row, studentId: hits.length === 1 ? hits[0].student.id : null, candidates: hits.map((m) => m.student.id), picked: false };
  });
  const claims = new Map<string, number>();
  for (const m of auto) if (m.studentId && !m.picked) claims.set(m.studentId, (claims.get(m.studentId) ?? 0) + 1);
  const matched = auto.map((m) => (m.studentId && !m.picked && (claims.get(m.studentId) ?? 0) > 1 ? { ...m, studentId: null } : m));
  // A hand pick of a student another row already holds would overwrite that row's grade (#467): it is dropped.
  const held = new Set(matched.flatMap((m) => (m.studentId && !m.picked ? [m.studentId] : [])));
  return matched.map((m) => {
    if (!m.picked || !m.studentId) return m;
    if (held.has(m.studentId)) return { ...m, studentId: null };
    held.add(m.studentId);
    return m;
  });
}

export type CellStatus = 'new' | 'same' | 'conflict' | 'invalid' | 'empty';

export interface PlannedCell {
  studentId: string;
  status: CellStatus;
  raw: string;
  mark?: Mark;
  note?: string;
  current?: GradeEntryRecord;
}

const sameMark = (a: Mark, b: Mark) => a.value === b.value && (a.symbol ?? '') === (b.symbol ?? '') && (a.tendency ?? '') === (b.tendency ?? '');

/** What one column does to one item: a cell per matched row, read on the item's scale and compared with the grade it already has. */
export function planColumn(table: GradeTable, column: number, matches: readonly RowMatch[], item: GradeItemRecord, scheme: GradingScheme, entries: readonly GradeEntryRecord[]): PlannedCell[] {
  const scale = itemScale(item, scheme);
  return matches.flatMap((m): PlannedCell[] => {
    if (!m.studentId) return [];
    const raw = m.row.cells[column] ?? '';
    const note = m.row.notes[column] || undefined;
    const current = entries.find((e) => e.itemId === item.id && e.studentId === m.studentId);
    if (!raw.trim()) return [{ studentId: m.studentId, status: 'empty', raw }];
    const mark = parseGradeInput(raw, scale, scheme, item.maxPoints);
    if (!mark) return [{ studentId: m.studentId, status: 'invalid', raw }];
    const has = current && (current.value !== undefined || !!current.symbol);
    if (!has) return [{ studentId: m.studentId, status: 'new', raw, mark, note, current }];
    const same = sameMark(mark, current) && (note === undefined || note === current.note);
    return [{ studentId: m.studentId, status: same ? 'same' : 'conflict', raw, mark, note, current }];
  });
}

/** The marks to write: new cells, and conflicting ones when the teacher chose to overwrite. */
export function marksToWrite(cells: readonly PlannedCell[], overwrite: boolean): { studentId: string; mark: Mark; note?: string }[] {
  return cells.flatMap((c) => (c.mark && (c.status === 'new' || (overwrite && c.status === 'conflict')) ? [{ studentId: c.studentId, mark: c.mark, note: c.note }] : []));
}
