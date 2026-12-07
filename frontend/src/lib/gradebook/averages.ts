/** Weighted averages of the gradebook (issue #375): items within a category by their weight, categories by theirs, per term or the whole year. Two decimals for display, never rounded to a final grade. Pure. */
import type { GradeItemRecord, GradingScheme } from '#lib/db/schema';
import { itemCategory, itemTerm, termOf } from './schemes';

/** A student's value on an item in the course's scale, or null when there is none that counts. */
export type ValueOf = (itemId: string, studentId: string) => number | null;

export interface StudentAverages {
  /** Per category id; null when the category has no counting grade. */
  categories: Map<string, number | null>;
  overall: number | null;
}

/** The items that count in *scope* (a term id, or "year" for every term): not excluded, no final grades. */
export function countingItems(items: readonly GradeItemRecord[], scheme: GradingScheme, scope: string): GradeItemRecord[] {
  return items.filter((i) => !i.excluded && i.type !== 'final' && (scope === 'year' || itemTerm(i, scheme) === scope));
}

/** The shown scope survives a reload unless the scheme dropped it (a removed term, a switched-off year average); then today's term, else the first one. */
export function keptScope(current: string, scheme: Pick<GradingScheme, 'terms' | 'yearAverage'>, on: string): string {
  if (current === 'year' ? scheme.yearAverage : scheme.terms.some((x) => x.id === current)) return current;
  return termOf(on, scheme.terms) ?? scheme.terms[0]?.id ?? 'year';
}

function weighted(pairs: readonly [number, number][]): number | null {
  const total = pairs.reduce((sum, [, w]) => sum + w, 0);
  return total > 0 ? pairs.reduce((sum, [v, w]) => sum + v * w, 0) / total : null;
}

const positive = (w: number | undefined) => (typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : 0);

/** One student's averages in *scope*; a category without grades is left out of the overall average. */
export function studentAverages(scheme: GradingScheme, items: readonly GradeItemRecord[], studentId: string, valueOf: ValueOf, scope: string): StudentAverages {
  const byCategory = new Map<string, [number, number][]>();
  for (const item of countingItems(items, scheme, scope)) {
    const value = valueOf(item.id, studentId);
    const cat = itemCategory(item, scheme);
    if (value === null || !cat) continue;
    byCategory.set(cat, [...(byCategory.get(cat) ?? []), [value, item.weight === undefined ? 1 : positive(item.weight)]]);
  }
  const categories = new Map<string, number | null>();
  const overall: [number, number][] = [];
  for (const cat of scheme.categories) {
    const avg = weighted(byCategory.get(cat.id) ?? []);
    categories.set(cat.id, avg);
    if (avg !== null) overall.push([avg, positive(cat.weight)]);
  }
  return { categories, overall: weighted(overall) };
}

/** The class average of one item over the students given. */
export function itemAverage(itemId: string, studentIds: readonly string[], valueOf: ValueOf): number | null {
  const values = studentIds.map((id) => valueOf(itemId, id)).filter((v): v is number => v !== null);
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}
