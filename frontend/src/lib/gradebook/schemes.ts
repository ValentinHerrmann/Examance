/** Grading schemes (issue #375): the built-in templates, terms and the defaults an item takes. Pure: names come in through *label*, so no store or i18n import. */
import { convert, inScaleRange } from './scales';
import { parseSchoolYear, SCHOOL_YEAR_START_MONTH, schoolYearOf, schoolYearOfIso } from '#lib/utils/listSections';
import type { CourseRecord, CourseScale, GradeCategory, GradeItemRecord, GradeItemType, GradeSymbol, GradeTerm, GradingScheme } from '#lib/db/schema';
import { round2 } from '#lib/utils/decimals';

export type SchemeTemplateId = 'bavaria_sek1' | 'bavaria_oberstufe' | 'written_oral' | 'simple';

export const SCHEME_TEMPLATES: readonly SchemeTemplateId[] = ['bavaria_sek1', 'bavaria_oberstufe', 'written_oral', 'simple'];

/** Every item type a teacher picks (exam and final items are generated). */
export const ITEM_TYPES: readonly GradeItemType[] = ['oral', 'presentation', 'project', 'abfrage', 'practical', 'other'];

/** Translated names a template needs: categories, terms, symbols stay text in the scheme once chosen. */
export type SchemeLabel = (key: 'large' | 'small' | 'written' | 'oral' | 'all' | 'exams' | 'term1' | 'term2' | 'term3' | 'term4') => string;

const DEFAULT_SYMBOLS = ['++', '+', 'o', '-', '--'];
const DEFAULT_POINTS = [2, 1, 0, -1, -2];
const defaultValues = (scale: CourseScale): number[] => (scale === 'grades' ? [1, 2, 3, 4, 5] : [14, 11, 8, 5, 2]);

/** The template symbols, with points for a points-mode participation scheme (issue #389). */
const symbolsFor = (scale: CourseScale): GradeSymbol[] => {
  const values = defaultValues(scale);
  return DEFAULT_SYMBOLS.map((symbol, i) => ({ symbol, value: values[i], points: DEFAULT_POINTS[i] }));
};

/** Still a scale's template symbols: the current ones, or those saved before symbols had points. */
function isDefaultSymbols(symbols: readonly GradeSymbol[], scale: CourseScale): boolean {
  const json = JSON.stringify(symbols);
  const legacy = defaultValues(scale).map((value, i) => ({ symbol: DEFAULT_SYMBOLS[i], value }));
  return json === JSON.stringify(symbolsFor(scale)) || json === JSON.stringify(legacy);
}

/** Two half-years; the second starts on 15 February (Bavarian Zwischenzeugnis), editable per course. */
const halfYears = (label: SchemeLabel): GradeTerm[] => [
  { id: 'h1', name: label('term1'), start: '08-01' },
  { id: 'h2', name: label('term2'), start: '02-15' },
];

/** Four half-years over two school years (Bavarian Oberstufe, issue #408): 12/1 and 12/2 count with 13/1 and 13/2. */
const twoYearHalfYears = (label: SchemeLabel): GradeTerm[] => [
  ...halfYears(label),
  { id: 'h3', name: label('term3'), start: '08-01', yearOffset: 1 },
  { id: 'h4', name: label('term4'), start: '02-15', yearOffset: 1 },
];

const category = (id: string, name: string, weight: number, examDefault = false): GradeCategory => ({ id, name, weight, ...(examDefault ? { examDefault } : {}) });

/** A fresh scheme from a template. */
export function schemeFromTemplate(id: SchemeTemplateId, label: SchemeLabel): GradingScheme {
  const base = { templateId: id, tendencies: true, terms: halfYears(label) };
  switch (id) {
    case 'bavaria_sek1':
      return {
        ...base,
        scale: 'grades',
        symbols: symbolsFor('grades'),
        categories: [category('large', label('large'), 2, true), category('small', label('small'), 1)],
        yearAverage: true,
      };
    case 'bavaria_oberstufe':
      return {
        ...base,
        terms: twoYearHalfYears(label),
        scale: 'points15',
        tendencies: false,
        symbols: symbolsFor('points15'),
        categories: [category('exams', label('exams'), 1, true), category('small', label('small'), 1)],
        yearAverage: false,
      };
    case 'written_oral':
      return {
        ...base,
        scale: 'grades',
        symbols: symbolsFor('grades'),
        categories: [category('written', label('written'), 50, true), category('oral', label('oral'), 50)],
        yearAverage: true,
      };
    case 'simple':
      return { ...base, scale: 'grades', symbols: symbolsFor('grades'), categories: [category('all', label('all'), 1, true)], yearAverage: true };
  }
}

/** A scheme value (symbol, participation threshold) on the other scale by the official table: whole points, grades with two decimals. */
function onScale(value: number, from: CourseScale, to: CourseScale): number {
  const converted = convert(value, from, to);
  return to === 'points15' ? Math.round(converted) : round2(converted);
}

/** A scheme on a new scale: the template symbols when the old ones were the old scale's, else the own symbols, the participation thresholds and the risk threshold converted, so they keep counting the same. */
export function withScale(scheme: GradingScheme, scale: CourseScale): GradingScheme {
  if (scale === scheme.scale) return scheme;
  const from = scheme.scale;
  const untouched = isDefaultSymbols(scheme.symbols, from);
  const symbols = untouched ? symbolsFor(scale) : scheme.symbols.map((s) => (typeof s.value === 'number' ? { ...s, value: onScale(s.value, from, scale) } : s));
  const thresholds = scheme.participation?.thresholds?.map((t) => ({ ...t, value: onScale(t.value, from, scale) }));
  const participation = scheme.participation && thresholds ? { ...scheme.participation, thresholds } : scheme.participation;
  const riskThreshold = scheme.riskThreshold === undefined ? undefined : onScale(scheme.riskThreshold, from, scale);
  return { ...scheme, scale, tendencies: scale === 'grades' && scheme.tendencies, symbols, participation, riskThreshold };
}

/** Another template on top of a scheme in use: the template's scale, categories and switches; the own terms (unless the template spans another number of school years), participation settings, risk threshold and edited symbols stay (converted to the template's scale). */
export function applyTemplate(current: GradingScheme, id: SchemeTemplateId, label: SchemeLabel): GradingScheme {
  const fresh = schemeFromTemplate(id, label);
  const rescaled = withScale(current, fresh.scale);
  const terms = courseYears(current) === courseYears(fresh) ? current.terms : fresh.terms;
  return { ...fresh, symbols: rescaled.symbols, terms, participation: rescaled.participation, riskThreshold: rescaled.riskThreshold };
}

/** Whether template *id* would drop terms the teacher made or changed: it runs over another number of school years, and no template has them. */
export function replacesOwnTerms(current: Pick<GradingScheme, 'terms'>, id: SchemeTemplateId, label: SchemeLabel): boolean {
  if (courseYears(current) === courseYears(schemeFromTemplate(id, label))) return false;
  const shape = (terms: readonly GradeTerm[]) => JSON.stringify(orderedTerms(terms).map((t) => [t.name, t.start, offsetOf(t)]));
  const own = shape(current.terms);
  return !SCHEME_TEMPLATES.some((template) => shape(schemeFromTemplate(template, label).terms) === own);
}

/** Whether template *id* would drop categories the teacher made or changed (none of the templates has them), so the editor asks first. */
export function replacesOwnCategories(current: Pick<GradingScheme, 'categories'>, id: SchemeTemplateId, label: SchemeLabel): boolean {
  const shape = (categories: readonly GradeCategory[]) => JSON.stringify(categories.map((c) => [c.name, c.weight, !!c.examDefault]));
  const own = shape(current.categories);
  const of = (template: SchemeTemplateId) => shape(schemeFromTemplate(template, label).categories);
  return own !== of(id) && !SCHEME_TEMPLATES.some((template) => of(template) === own);
}

/** A field's text as typed, until it is a valid value again; *bad* once it was left that way. */
export interface TypedText {
  text: string;
  bad: boolean;
}
/** The number cells of a symbol row that hold such a text. */
export type TypedSymbol = Partial<Record<'value' | 'points', TypedText>>;

/** The renamed symbols (old text → new text) from each row's text as loaded (`null` for an added row). */
export function symbolRenames(origins: readonly (string | null)[], symbols: readonly Pick<GradeSymbol, 'symbol'>[]): Map<string, string> {
  const renames = new Map<string, string>();
  symbols.forEach((s, i) => {
    const from = origins[i];
    if (from && from !== s.symbol.trim()) renames.set(from, s.symbol.trim());
  });
  return renames;
}

/** Days since 1 August of a MM-DD, so terms order within a school year. */
function schoolDay(monthDay: string): number {
  const [m, d] = monthDay.split('-').map(Number);
  const month = ((m || SCHOOL_YEAR_START_MONTH) - SCHOOL_YEAR_START_MONTH + 12) % 12; // school-year start month = 0 … the month before = 11
  return month * 31 + (d || 1);
}

/** The school years a course spans (issue #408): one more than the highest term offset, at least 1. */
export function courseYears(scheme: { terms: readonly GradeTerm[] }): number {
  return Math.max(0, ...scheme.terms.map(offsetOf)) + 1;
}

/** A term's school year in the course, as a whole number from 0. */
const offsetOf = (term: Pick<GradeTerm, 'yearOffset'>): number => Math.max(0, Math.floor(term.yearOffset ?? 0));

/** Where a term starts along the whole course: its school year, then its day in that year. */
const position = (term: GradeTerm): number => offsetOf(term) * 372 + schoolDay(term.start);

/** The terms in course order: by school year, then by start. */
export function orderedTerms(terms: readonly GradeTerm[]): GradeTerm[] {
  return [...terms].sort((a, b) => position(a) - position(b));
}

/** The first calendar year of a course's (first) school year: its typed school year, else the year it was created in; null without either. */
export function courseStartYear(course: Pick<CourseRecord, 'schoolYear' | 'createdAt'>): number | null {
  const typed = parseSchoolYear(course.schoolYear);
  if (typed !== null) return typed;
  const created = course.createdAt ? new Date(course.createdAt) : null;
  return created && !Number.isNaN(created.getTime()) ? schoolYearOf(created) : null;
}

/** A date's school year in the course (0 = first), held inside the course; 0 without a start year. */
function dateOffset(date: string, terms: readonly GradeTerm[], startYear: number | null | undefined): number {
  if (startYear === null || startYear === undefined) return 0;
  return Math.min(Math.max(schoolYearOfIso(date) - startYear, 0), courseYears({ terms }) - 1);
}

/** The term a date (ISO) falls in: the last one started by then, the first before any start; *startYear* (the course's) places the date in a course over several school years. */
export function termOf(date: string | undefined, terms: readonly GradeTerm[], startYear?: number | null): string | undefined {
  if (!terms.length) return undefined;
  const ordered = orderedTerms(terms);
  if (!date) return ordered[0].id;
  const at = dateOffset(date, terms, startYear) * 372 + schoolDay(date.slice(5, 10));
  return [...ordered].reverse().find((t) => position(t) <= at)?.id ?? ordered[0].id;
}

/** The date (ISO) of a MM-DD in the school year starting on 1 August of *startYear*. */
function schoolDate(monthDay: string, startYear: number): string {
  const [m, d] = monthDay.split('-').map(Number);
  const month = m || SCHOOL_YEAR_START_MONTH;
  return isoDay(month >= SCHOOL_YEAR_START_MONTH ? startYear : startYear + 1, month, d || 1);
}

/** An ISO date from parts; overflowing days roll over (02-29 in a common year is 1 March). */
function isoDay(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

/** The ISO date one day before *iso*. */
function dayBefore(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return isoDay(y, m, d - 1);
}

/** The dates (ISO, inclusive) of the term that holds *date*, as `termOf` picks it: from its start to the day before the next term starts (the last term runs to 31 July of the course's last school year). Without terms the whole school year; a date before the first start belongs to the first term, which then starts on 1 August. */
export function termRange(date: string, terms: readonly GradeTerm[], startYear?: number | null): { from: string; to: string } {
  const own = schoolYearOfIso(date);
  if (!terms.length) return { from: isoDay(own, 8, 1), to: isoDay(own + 1, 7, 31) };
  // A course over several years has fixed years, so a date outside it gets its nearest real term; one-year terms repeat every school year.
  const first = startYear !== null && startYear !== undefined && courseYears({ terms }) > 1 ? startYear : own;
  const ordered = orderedTerms(terms);
  const index = ordered.findIndex((t) => t.id === termOf(date, terms, startYear));
  const yearOf = (t: GradeTerm) => first + offsetOf(t);
  const start = schoolDate(ordered[index].start, yearOf(ordered[index]));
  const next = ordered[index + 1];
  const to = next ? dayBefore(schoolDate(next.start, yearOf(next))) : isoDay(yearOf(ordered[index]) + 1, 7, 31);
  const yearStart = isoDay(yearOf(ordered[index]), 8, 1);
  return { from: start <= date ? start : yearStart, to };
}

/** The term an item counts in: its own when still in the scheme, else by its date (in the course starting in *startYear*). */
export function itemTerm(item: Pick<GradeItemRecord, 'termId' | 'date'>, scheme: Pick<GradingScheme, 'terms'>, startYear?: number | null): string | undefined {
  return item.termId && scheme.terms.some((t) => t.id === item.termId) ? item.termId : termOf(item.date, scheme.terms, startYear);
}

/** The category an item counts in: its own when still in the scheme, else the exam category for exams and the first other one for the rest. */
export function itemCategory(item: Pick<GradeItemRecord, 'categoryId' | 'type'>, scheme: Pick<GradingScheme, 'categories'>): string | undefined {
  if (item.categoryId && scheme.categories.some((c) => c.id === item.categoryId)) return item.categoryId;
  return defaultCategory(item.type ?? 'other', scheme);
}

/** How many *items* count in category or term *id* of the stored *scheme*; removing it moves them to the default category or the term of their date, so the editor asks first (#467). */
export function itemsCountedIn(kind: 'category' | 'term', id: string, items: readonly GradeItemRecord[], scheme: GradingScheme | undefined, startYear?: number | null): number {
  if (!scheme) return 0;
  if (kind === 'term') return items.filter((i) => itemTerm(i, scheme, startYear) === id).length;
  return items.filter((i) => i.type !== 'final' && itemCategory(i, scheme) === id).length;
}

/** Where an item of *type* goes by default. */
export function defaultCategory(type: GradeItemType, scheme: Pick<GradingScheme, 'categories'>): string | undefined {
  const exam = scheme.categories.find((c) => c.examDefault) ?? scheme.categories[0];
  if (type === 'exam') return exam?.id;
  return (scheme.categories.find((c) => c.id !== exam?.id) ?? exam)?.id;
}

/** The category a newly linked exam is offered with: the exam category only for a Schulaufgabe, else where the other grades go. */
export function examCategory(testart: string | undefined, scheme: Pick<GradingScheme, 'categories'>): string | undefined {
  return testart?.trim().toLowerCase() === 'schulaufgabe' ? defaultCategory('exam', scheme) : defaultCategory('other', scheme);
}

/** A new category id, never one used before: items keep the id of a deleted category and must not land in a new one (#467). */
export const newCategoryId = (): string => `c-${crypto.randomUUID()}`;

/** A new term id, never one used before (as `newCategoryId`). */
export const newTermId = (): string => `t-${crypto.randomUUID()}`;

/** Why a scheme draft cannot be saved, as the editor names it beside its Save button. */
export type SchemeProblem = 'symbolBlank' | 'symbolDouble' | 'stepRange' | 'riskRange' | 'categoryMissing' | 'categoryName' | 'categoryWeight' | 'termMissing' | 'termName';

/** Symbols and the participation steps count always (both focuses show them); `participation` skips the hidden categories, terms and risk threshold. Symbol values are free; step grades and the risk threshold must lie on the scale (#467). */
export function schemeProblems(draft: Pick<GradingScheme, 'categories' | 'terms' | 'symbols' | 'scale' | 'participation' | 'riskThreshold'>, focus?: 'participation'): SchemeProblem[] {
  const names = draft.symbols.map((s) => s.symbol.trim());
  const filled = names.filter(Boolean);
  const hidden = focus === 'participation';
  const checks: Record<SchemeProblem, boolean> = {
    // Grades and notes find their symbol by its text: a blank or doubled one would lose them.
    symbolBlank: filled.length !== names.length,
    symbolDouble: new Set(filled).size !== filled.length,
    stepRange: draft.participation?.calc === 'points' && !!draft.participation.thresholds?.some((t) => !inScaleRange(t.value, draft.scale)),
    riskRange: !hidden && draft.riskThreshold !== undefined && !inScaleRange(draft.riskThreshold, draft.scale),
    categoryMissing: !hidden && draft.categories.length === 0,
    categoryName: !hidden && draft.categories.some((c) => !c.name.trim()),
    categoryWeight: !hidden && draft.categories.some((c) => c.weight <= 0),
    termMissing: !hidden && draft.terms.length === 0,
    termName: !hidden && draft.terms.some((term) => !term.name.trim()),
  };
  return (Object.keys(checks) as SchemeProblem[]).filter((problem) => checks[problem]);
}

/** Whether a scheme draft cannot be saved. */
export const schemeInvalid = (draft: Parameters<typeof schemeProblems>[0], focus?: 'participation'): boolean => schemeProblems(draft, focus).length > 0;
