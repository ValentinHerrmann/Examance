/** The course grade table's shared row model (docs/dev/gradebook.md "Visualisation"): the year's columns by date, each student's per-term and year averages, sorting and the cell descriptions, read alike by the table (md and up) and the phone cards. Pure. */
import { gradeTint } from '#lib/analytics/gradingKey';
import type { CourseMember } from '#lib/courses/courseRoster';
import { isActive } from '#lib/courses/courseRoster';
import type { GradeEntryRecord, GradeItemRecord, GradingScheme } from '#lib/db/schema';
import { studentAverages, type StudentAverages, type ValueOf } from './averages';
import { examGradeFor, type ExamGrades } from './examGrades';
import { isUnconfirmedAgentEntry } from './agentGrades';
import { mostlyFilled, reportSuggestion, sortRows, type SortDirection } from './insights';
import { entryValue, formatEntry, formatGrade, gradeStep, itemScale } from './scales';
import { itemCategory, itemTerm, orderedTerms } from './schemes';
import { planRows, slotOf, type PlanRow } from './sheetPlan';
import { compareText } from '#lib/utils/listSort';
import { round2 } from '#lib/utils/decimals';
import { meanOf } from '#lib/utils/mean';

export interface YearColumn {
  item: GradeItemRecord;
  termId: string | undefined;
  /** The first column of a new term (a dashed border in the table, a divider on the cards). */
  termStart: boolean;
}

/** Every graded item of the year (no final grades, only categories still in the scheme) by date, then title. */
export function yearColumns(scheme: GradingScheme, items: readonly GradeItemRecord[], startYear?: number | null): YearColumn[] {
  const known = new Set(scheme.categories.map((c) => c.id));
  const ordered = items
    .filter((i) => i.type !== 'final' && known.has(itemCategory(i, scheme) ?? ''))
    .sort((a, b) => compareText(a.date ?? '', b.date ?? '') || compareText(a.title ?? '', b.title ?? ''));
  return ordered.map((item, i) => {
    const termId = itemTerm(item, scheme, startYear);
    return { item, termId, termStart: i > 0 && itemTerm(ordered[i - 1], scheme, startYear) !== termId };
  });
}

/** Consecutive columns of one term, for the table's term headers. */
export function termRuns(columns: readonly YearColumn[]): { termId: string | undefined; span: number }[] {
  const runs: { termId: string | undefined; span: number }[] = [];
  columns.forEach((c, i) => {
    const last = runs.at(-1);
    if (last && i > 0 && !c.termStart) last.span++;
    else runs.push({ termId: c.termId, span: 1 });
  });
  return runs;
}

export interface GradebookRow {
  member: CourseMember;
  sid: string;
  name: string;
  left: boolean;
  /** Per term id, and `YEAR` when the scheme has a year average: category averages and the overall average. */
  terms: Map<string, StudentAverages>;
  /** The year average, only when the scheme has one. */
  year: number | null;
  /** What sort, risk, trend and distance read: the year average, else the latest term with a value. */
  headline: number | null;
  /** The term whose average is the headline; null when it is the year average. */
  headlineTerm: string | null;
}

/** The headline average: the year average when the scheme has one, else the latest term that has a value. */
export function headlineAverage(scheme: Pick<GradingScheme, 'terms' | 'yearAverage'>, terms: ReadonlyMap<string, StudentAverages>, year: number | null): { value: number | null; termId: string | null } {
  if (scheme.yearAverage) return { value: year, termId: null };
  const latest = orderedTerms(scheme.terms).reverse().find((term) => (terms.get(term.id)?.overall ?? null) !== null);
  return latest ? { value: terms.get(latest.id)?.overall ?? null, termId: latest.id } : { value: null, termId: orderedTerms(scheme.terms).at(-1)?.id ?? null };
}

/** The year's key among a row's term averages, the open blocks and the `cat:` sort keys. */
export const YEAR = 'year';

/** The averages blocks a scheme has: every term, then the year when it has a year average. */
export const blockIds = (scheme: Pick<GradingScheme, 'terms' | 'yearAverage'>): string[] => [...orderedTerms(scheme.terms).map((term) => term.id), ...(scheme.yearAverage ? [YEAR] : [])];

/** With a year average, the last term's report grade is the year's (Jahreszeugnis) and shows in the year block; returns that term's id. */
export const yearReportTerm = (scheme: Pick<GradingScheme, 'terms' | 'yearAverage'>): string | null => (scheme.yearAverage ? (orderedTerms(scheme.terms).at(-1)?.id ?? null) : null);

/** The development sparkline belongs to the year block: hidden while the year is collapsed; always there without a year average. */
export const developmentShown = (scheme: Pick<GradingScheme, 'yearAverage'>, open: ReadonlySet<string>) => !scheme.yearAverage || open.has(YEAR);

/** The narrowest an open averages block gets, in rem, so its term name fits. */
const BLOCK_MIN = 7.5;

/** Fixed column widths in rem, in table order (student, grade columns, averages blocks, development); null = a grade column, which shares the rest of the width equally. Keep in step with `GradebookHead`. */
export function columnWidths(scheme: Pick<GradingScheme, 'terms' | 'yearAverage' | 'categories'>, open: ReadonlySet<string>, gradeColumns: number): (number | null)[] {
  const cats = shownCategories(scheme).map(() => 5);
  const yearTerm = yearReportTerm(scheme);
  // A lone Ø column widens so the term name above it fits.
  const avg = (alone: boolean) => (alone ? BLOCK_MIN : 5);
  const terms = orderedTerms(scheme.terms).flatMap((term) => (open.has(term.id) ? [...cats, avg(!cats.length && term.id === yearTerm), ...(term.id === yearTerm ? [] : [4.5])] : [2]));
  let year: number[] = [];
  if (scheme.yearAverage) year = open.has(YEAR) ? [...cats, 5, 4.5] : [BLOCK_MIN];
  return [12, ...Array<null>(gradeColumns).fill(null), ...terms, ...year, ...(developmentShown(scheme, open) ? [7] : [])];
}

/** The narrowest a grade column gets before the table scrolls sideways, in rem. */
export const GRADE_COLUMN_MIN = 3;

/** Category average columns only add something with two or more categories; with one they repeat Ø. */
export const shownCategories = (scheme: Pick<GradingScheme, 'categories'>) => (scheme.categories.length > 1 ? scheme.categories : []);

export function buildRows(scheme: GradingScheme, items: readonly GradeItemRecord[], members: readonly CourseMember[], valueOf: ValueOf, startYear?: number | null): GradebookRow[] {
  return members.map((member) => {
    const sid = member.student.id;
    const terms = new Map(blockIds(scheme).map((id) => [id, studentAverages(scheme, items, sid, valueOf, id, startYear)]));
    const year = terms.get(YEAR)?.overall ?? null;
    const head = headlineAverage(scheme, terms, year);
    return { member, sid, name: member.student.studentName ?? '', left: !isActive(member.enrolment), terms, year, headline: head.value, headlineTerm: head.termId };
  });
}

export type GradebookSort = { key: string; dir: SortDirection } | null;

/** Sort keys: `name`, `item:<id>`, `cat:<term>:<cat>`, `term:<id>`, `overall` (the headline). */
export function sortValue(row: GradebookRow, key: string, valueOf: ValueOf): number | null {
  const [kind, a, b] = key.split(':');
  if (kind === 'item') return valueOf(a, row.sid);
  if (kind === 'cat') return row.terms.get(a)?.categories.get(b) ?? null;
  if (kind === 'term') return row.terms.get(a)?.overall ?? null;
  return row.headline;
}

/** Rows in the chosen order; names A–Z on "best", students who left always last. */
export function sortedRows(rows: readonly GradebookRow[], sort: GradebookSort, scheme: Pick<GradingScheme, 'scale'>, valueOf: ValueOf): readonly GradebookRow[] {
  if (!sort) return rows;
  if (sort.key === 'name') return [...rows].sort((a, b) => Number(a.left) - Number(b.left) || (sort.dir === 'best' ? 1 : -1) * compareText(a.name, b.name));
  return sortRows(rows, (r) => sortValue(r, sort.key, valueOf), (r) => r.left, sort.dir, scheme.scale);
}

/** Best first, worst first, then the class order again. */
export function nextSort(current: GradebookSort, key: string): GradebookSort {
  if (current?.key !== key) return { key, dir: 'best' };
  return current.dir === 'best' ? { key, dir: 'worst' } : null;
}

export interface CellDescription {
  text: string;
  /** The points beneath a grade. */
  sub?: string;
  provisional?: boolean;
  aiOpen?: boolean;
  /** Exam items: several graded papers of this student, none picked yet. */
  conflict?: boolean;
  note?: string;
  tip?: string;
  changed?: boolean;
}

export interface CellContext {
  scheme: GradingScheme;
  examGrades: ReadonlyMap<string, ExamGrades>;
  entryMap: ReadonlyMap<string, GradeEntryRecord>;
  changed: ReadonlySet<string>;
  plans: ReadonlyMap<string, PlanRow[]>;
  formatDate: (date: string) => string;
}

/** Points on the 15-point scale to two decimals, grades as grades. */
export const valueFormatter = (scheme: Pick<GradingScheme, 'scale'>) => (v: number) => (scheme.scale === 'grades' ? formatGrade(v) : String(round2(v)));

/** A points column shows its grade, the points go beneath; without a grade (no maximum) only the points. */
export function markText(entry: GradeEntryRecord, item: GradeItemRecord, scheme: GradingScheme): { text: string; sub?: string } {
  const shown = formatEntry(entry, item, scheme);
  if (itemScale(item, scheme) !== 'raw') return { text: shown };
  const grade = entryValue(entry, item, scheme);
  return grade === null ? { text: shown } : { text: valueFormatter(scheme)(grade), sub: shown };
}

/** A presentation's plan per sheet use (issue #387), for the cell tip: the student's day and topic. */
export function slotNote(ctx: CellContext, item: GradeItemRecord, sid: string): string | undefined {
  const slot = slotOf(ctx.plans.get(item.id) ?? [], sid)?.slot;
  if (!slot) return undefined;
  return [slot.date && ctx.formatDate(slot.date), slot.topic].filter(Boolean).join(', ') || undefined;
}

export function describeCell(ctx: CellContext, item: GradeItemRecord, sid: string): CellDescription {
  if (item.type === 'exam' && item.examId) {
    const grades = ctx.examGrades.get(item.examId);
    const g = examGradeFor(grades, item, sid);
    if (g) return { text: g.label, provisional: g.provisional };
    // Several graded papers and no pick yet: nothing counts, the cell says why (#467).
    return grades?.conflicts.has(sid) ? { text: '?', conflict: true } : { text: '' };
  }
  const entry = ctx.entryMap.get(`${item.id}|${sid}`);
  const tip = [entry?.note, slotNote(ctx, item, sid)].filter(Boolean).join(' · ') || undefined;
  if (!entry) return { text: '', tip };
  return { ...markText(entry, item, ctx.scheme), aiOpen: isUnconfirmedAgentEntry(entry), note: entry.note, tip, changed: ctx.changed.has(`${item.id}|${sid}`) };
}

export interface GradebookView {
  columns: YearColumn[];
  rows: GradebookRow[];
  /** Active students. */
  ids: string[];
  /** Items most of the class has a value on: an empty cell there is marked as missing. */
  filled: Set<string>;
  ctx: CellContext;
  /** The class means of each block's category averages and overall average (active students), by term id and `YEAR`. */
  classTerms: Map<string, StudentAverages>;
  classYear: number | null;
}

/** The class mean a row's headline compares with: of the same term, or of the year. */
export const classHeadlineFor = (view: Pick<GradebookView, 'classTerms' | 'classYear'>, row: Pick<GradebookRow, 'headlineTerm'>): number | null =>
  row.headlineTerm === null ? view.classYear : (view.classTerms.get(row.headlineTerm)?.overall ?? null);

export interface ViewInput {
  scheme: GradingScheme;
  items: readonly GradeItemRecord[];
  members: readonly CourseMember[];
  entries: readonly GradeEntryRecord[];
  examGrades: ReadonlyMap<string, ExamGrades>;
  valueOf: ValueOf;
  changed: ReadonlySet<string>;
  formatDate: (date: string) => string;
  /** The course's first school year (`courseStartYear`), so dated items find their term in a course over several years. */
  startYear?: number | null;
}

export function buildView(input: ViewInput): GradebookView {
  const { scheme, items, members, valueOf } = input;
  const columns = yearColumns(scheme, items, input.startYear);
  const rows = buildRows(scheme, items, members, valueOf, input.startYear);
  const ids = rows.filter((r) => !r.left).map((r) => r.sid);
  const plans = new Map(items.filter((i) => i.schedule).map((i) => [i.id, planRows({ teams: i.teams ?? [], schedule: i.schedule ?? [] }, ids)]));
  const ctx: CellContext = { scheme, examGrades: input.examGrades, entryMap: new Map(input.entries.map((e) => [`${e.itemId}|${e.studentId}`, e])), changed: input.changed, plans, formatDate: input.formatDate };
  const filled = new Set(columns.filter((c) => mostlyFilled(c.item.id, ids, valueOf)).map((c) => c.item.id));
  const active = rows.filter((r) => !r.left);
  const classTerms = new Map(
    blockIds(scheme).map((id) => {
      const of = active.map((r) => r.terms.get(id));
      const categories = new Map(scheme.categories.map((cat) => [cat.id, meanOf(of.map((a) => a?.categories.get(cat.id) ?? null))]));
      return [id, { categories, overall: meanOf(of.map((a) => a?.overall ?? null)) }];
    })
  );
  return { columns, rows, ids, filled, ctx, classTerms, classYear: meanOf(active.map((r) => r.year)) };
}

/** A soft background in the grade colour; none without a counting value. */
export const tintStyle = (v: number | null, scale: GradingScheme['scale']) => (v === null ? '' : 'background-color: ' + gradeTint(`var(--color-grade-${gradeStep(v, scale)})`));
/** An average cell: the same 4px start edge everywhere (transparent without a value) so the columns line up, plus the tint. */
export const edgeStyle = (v: number | null, scale: GradingScheme['scale']) => 'border-inline-start-color: ' + (v === null ? 'transparent' : `var(--color-grade-${gradeStep(v, scale)})`) + '; ' + tintStyle(v, scale);
/** Text in the grade colour, darkened toward the text colour so light steps stay readable. */
export const gradeTextStyle = (v: number, scale: GradingScheme['scale']) => `color: color-mix(in oklab, var(--color-grade-${gradeStep(v, scale)}) 70%, var(--color-content))`;

/** The averages blocks open on first visit: none with a year average (it shows collapsed), else the latest term anyone has an average in. Ids are term ids or `YEAR`. */
export function defaultOpen(scheme: Pick<GradingScheme, 'terms' | 'yearAverage'>, rows: readonly Pick<GradebookRow, 'terms'>[]): Set<string> {
  if (scheme.yearAverage) return new Set();
  const latest = orderedTerms(scheme.terms).reverse().find((term) => rows.some((r) => (r.terms.get(term.id)?.overall ?? null) !== null));
  return new Set(latest ? [latest.id] : []);
}

/** Where this browser remembers a course's open averages blocks. */
export const openStorageKey = (courseId: string) => `gradebook.open.${courseId}`;

/** The stored open blocks, or null when nothing (valid) is stored. */
export function parseOpen(raw: string | null): Set<string> | null {
  if (!raw) return null;
  try {
    const ids: unknown = JSON.parse(raw);
    return Array.isArray(ids) && ids.every((x) => typeof x === 'string') ? new Set(ids) : null;
  } catch {
    return null;
  }
}

/** The entered report grade when it differs from the suggestion the average gives (the phone cards show only those), else null. */
export function changedReport(entry: GradeEntryRecord | undefined, item: GradeItemRecord | undefined, scheme: GradingScheme, average: number | null): string | null {
  if (!entry || !item) return null;
  const text = formatEntry(entry, item, scheme);
  if (average === null) return text || null;
  const grade = reportSuggestion(average, scheme.scale).grade;
  const suggested = scheme.scale === 'grades' ? formatGrade(grade) : String(grade);
  // Compared as text so a tendency (2- against 2) counts as a change.
  return text === suggested ? null : text || null;
}
