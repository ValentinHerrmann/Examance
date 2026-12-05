/** Grading schemes (issue #375): the built-in templates, terms and the defaults an item takes. Pure: names come in through *label*, so no store or i18n import. */
import type { CourseScale, GradeCategory, GradeItemRecord, GradeItemType, GradeSymbol, GradeTerm, GradingScheme } from '#lib/db/schema';

export type SchemeTemplateId = 'bavaria_sek1' | 'bavaria_oberstufe' | 'written_oral' | 'simple';

export const SCHEME_TEMPLATES: readonly SchemeTemplateId[] = ['bavaria_sek1', 'bavaria_oberstufe', 'written_oral', 'simple'];

/** Every item type a teacher picks (exam and final items are generated). */
export const ITEM_TYPES: readonly GradeItemType[] = ['oral', 'presentation', 'project', 'quiz', 'abfrage', 'practical', 'other'];

/** Translated names a template needs: categories, terms, symbols stay text in the scheme once chosen. */
export type SchemeLabel = (key: 'large' | 'small' | 'written' | 'oral' | 'all' | 'exams' | 'term1' | 'term2') => string;

const symbolsFor = (scale: CourseScale): GradeSymbol[] => {
  const values = scale === 'grades' ? [1, 2, 3, 4, 5] : [14, 11, 8, 5, 2];
  return ['++', '+', 'o', '-', '--'].map((symbol, i) => ({ symbol, value: values[i] }));
};

/** Two half-years; the second starts on 15 February (Bavarian Zwischenzeugnis), editable per course. */
const halfYears = (label: SchemeLabel): GradeTerm[] => [
  { id: 'h1', name: label('term1'), start: '08-01' },
  { id: 'h2', name: label('term2'), start: '02-15' },
];

const category = (id: string, name: string, weight: number, examDefault = false): GradeCategory => ({ id, name, weight, ...(examDefault ? { examDefault } : {}) });

/** A fresh scheme from a template. */
export function schemeFromTemplate(id: SchemeTemplateId, label: SchemeLabel): GradingScheme {
  const base = { templateId: id, tendencies: true, tendencyStep: 0.3, terms: halfYears(label) };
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

/** Symbols that fit a new scale: the defaults when the old ones were the old scale's defaults, else kept. */
export function withScale(scheme: GradingScheme, scale: CourseScale): GradingScheme {
  if (scale === scheme.scale) return scheme;
  const untouched = JSON.stringify(scheme.symbols) === JSON.stringify(symbolsFor(scheme.scale));
  return { ...scheme, scale, tendencies: scale === 'grades' && scheme.tendencies, symbols: untouched ? symbolsFor(scale) : scheme.symbols };
}

/** Days since 1 August of a MM-DD, so terms order within a school year. */
function schoolDay(monthDay: string): number {
  const [m, d] = monthDay.split('-').map(Number);
  const month = ((m || 8) + 4) % 12; // August = 0 … July = 11
  return month * 31 + (d || 1);
}

/** The term a date (ISO) falls in: the last one started by then, the first before any start. */
export function termOf(date: string | undefined, terms: readonly GradeTerm[]): string | undefined {
  if (!terms.length) return undefined;
  if (!date) return terms[0].id;
  const day = schoolDay(date.slice(5, 10));
  const ordered = [...terms].sort((a, b) => schoolDay(a.start) - schoolDay(b.start));
  return [...ordered].reverse().find((t) => schoolDay(t.start) <= day)?.id ?? ordered[0].id;
}

/** The term an item counts in: its own when still in the scheme, else by its date. */
export function itemTerm(item: Pick<GradeItemRecord, 'termId' | 'date'>, scheme: Pick<GradingScheme, 'terms'>): string | undefined {
  return item.termId && scheme.terms.some((t) => t.id === item.termId) ? item.termId : termOf(item.date, scheme.terms);
}

/** The category an item counts in: its own when still in the scheme, else the exam category for exams and the first other one for the rest. */
export function itemCategory(item: Pick<GradeItemRecord, 'categoryId' | 'type'>, scheme: Pick<GradingScheme, 'categories'>): string | undefined {
  if (item.categoryId && scheme.categories.some((c) => c.id === item.categoryId)) return item.categoryId;
  return defaultCategory(item.type ?? 'other', scheme);
}

/** Where an item of *type* goes by default. */
export function defaultCategory(type: GradeItemType, scheme: Pick<GradingScheme, 'categories'>): string | undefined {
  const exam = scheme.categories.find((c) => c.examDefault) ?? scheme.categories[0];
  if (type === 'exam') return exam?.id;
  return (scheme.categories.find((c) => c.id !== exam?.id) ?? exam)?.id;
}

/** A new category id that the scheme does not use yet. */
export function newCategoryId(scheme: Pick<GradingScheme, 'categories'>): string {
  let n = scheme.categories.length + 1;
  while (scheme.categories.some((c) => c.id === `c${n}`)) n++;
  return `c${n}`;
}

/** A new term id that the scheme does not use yet. */
export function newTermId(scheme: Pick<GradingScheme, 'terms'>): string {
  let n = scheme.terms.length + 1;
  while (scheme.terms.some((t) => t.id === `t${n}`)) n++;
  return `t${n}`;
}
