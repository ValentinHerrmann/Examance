/** Gradebook visualisation (docs/dev/gradebook.md "Visualisation"): series, trends, distributions, risk, quartiles and sorting from the values the table already shows. One export per feature, so each can be dropped alone. Pure. */
import type { CourseScale, GradeItemRecord, GradingScheme } from '#lib/db/schema';
import { countingItems, type ValueOf } from './averages';
import { gradeStep } from './scales';
import { itemTerm } from './schemes';
import { compareText } from '#lib/utils/listSort';

/** Whether *a* is a better mark than *b*: lower grades, higher points. */
export const better = (a: number, b: number, scale: CourseScale): boolean => (scale === 'points15' ? a > b : a < b);

/** The counting items of *scope* in time order (date, then title), as the timeline charts read them. */
export function timeline(scheme: GradingScheme, items: readonly GradeItemRecord[], scope: string): GradeItemRecord[] {
  return countingItems(items, scheme, scope).sort((a, b) => compareText(a.date ?? '', b.date ?? '') || compareText(a.title ?? '', b.title ?? ''));
}

export interface SeriesPoint {
  item: GradeItemRecord;
  value: number;
}

/** One student's counting values in *scope*, in time order; items without a value are left out. */
export function studentSeries(scheme: GradingScheme, items: readonly GradeItemRecord[], studentId: string, valueOf: ValueOf, scope: string): SeriesPoint[] {
  return timeline(scheme, items, scope).flatMap((item) => {
    const value = valueOf(item.id, studentId);
    return value === null ? [] : [{ item, value }];
  });
}

export interface ClassPoint {
  item: GradeItemRecord;
  mean: number;
  min: number;
  max: number;
}

/** The class mean, best and worst value per item of *scope*, in time order; items nobody has a value on are left out. */
export function classSeries(scheme: GradingScheme, items: readonly GradeItemRecord[], studentIds: readonly string[], valueOf: ValueOf, scope: string): ClassPoint[] {
  return timeline(scheme, items, scope).flatMap((item) => {
    const values = studentIds.map((id) => valueOf(item.id, id)).filter((v): v is number => v !== null);
    if (!values.length) return [];
    return [{ item, mean: mean(values), min: Math.min(...values), max: Math.max(...values) }];
  });
}

const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;

export interface Trend {
  direction: 'up' | 'down' | 'flat';
  /** Mean of the latest three values and of all earlier ones. */
  recent: number;
  before: number;
}

/** Latest three values against all earlier ones; null below four values. "up" means better on either scale; a gap under half a grade (1.5 points) is flat. */
export function trendOf(values: readonly number[], scale: CourseScale): Trend | null {
  if (values.length < 4) return null;
  const recent = mean(values.slice(-3));
  const before = mean(values.slice(0, -3));
  const minGap = scale === 'points15' ? 1.5 : 0.5;
  if (Math.abs(recent - before) < minGap) return { direction: 'flat', recent, before };
  return { direction: better(recent, before, scale) ? 'up' : 'down', recent, before };
}

/** How many values fall on each grade step 1–6 (index 0 = step 1). */
export function distribution(values: readonly (number | null)[], scale: CourseScale): number[] {
  const counts = [0, 0, 0, 0, 0, 0];
  for (const v of values) if (v !== null) counts[gradeStep(v, scale) - 1]++;
  return counts;
}

/** Whether at least half of the active students have a value on an item, so an empty cell there reads as missing. */
export function mostlyFilled(itemId: string, activeIds: readonly string[], valueOf: ValueOf): boolean {
  const filled = activeIds.filter((id) => valueOf(itemId, id) !== null).length;
  return activeIds.length > 0 && filled * 2 >= activeIds.length;
}

/** The scheme's risk threshold, or the default: grade 4.5, 5 points. */
export const riskThresholdOf = (scheme: Pick<GradingScheme, 'scale' | 'riskThreshold'>): number => scheme.riskThreshold ?? (scheme.scale === 'points15' ? 5 : 4.5);

/** Whether an overall average is at risk: at or above the threshold grade, below the threshold points. */
export function atRisk(average: number | null, scheme: Pick<GradingScheme, 'scale' | 'riskThreshold'>): boolean {
  if (average === null) return false;
  const threshold = riskThresholdOf(scheme);
  return scheme.scale === 'points15' ? average < threshold : average >= threshold;
}

/** The quarter of the class a value falls in (1 = best), by how many values are strictly better; ties share a quarter. */
export function quartileOf(value: number, values: readonly number[], scale: CourseScale): 1 | 2 | 3 | 4 | null {
  if (!values.length) return null;
  const ahead = values.filter((v) => better(v, value, scale)).length;
  return (Math.min(3, Math.floor((ahead / values.length) * 4)) + 1) as 1 | 2 | 3 | 4;
}

export type SortDirection = 'best' | 'worst';

/** Rows sorted by a value, best or worst first; rows without a value next, students who left always last, otherwise the given order. */
export function sortRows<T>(rows: readonly T[], valueOfRow: (row: T) => number | null, leftOf: (row: T) => boolean, direction: SortDirection, scale: CourseScale): T[] {
  const rank = (row: T) => {
    if (leftOf(row)) return 2;
    return valueOfRow(row) === null ? 1 : 0;
  };
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const byRank = rank(a.row) - rank(b.row);
      if (byRank) return byRank;
      const [va, vb] = [valueOfRow(a.row), valueOfRow(b.row)];
      if (va === null || vb === null || va === vb) return a.index - b.index;
      const first = better(va, vb, scale) === (direction === 'best');
      return first ? -1 : 1;
    })
    .map((x) => x.row);
}

/** Where a new term starts along a timeline (index of its first item), for the chart's dividers. */
export function termStarts(scheme: GradingScheme, ordered: readonly GradeItemRecord[]): { at: number; termId: string }[] {
  const starts: { at: number; termId: string }[] = [];
  ordered.forEach((item, at) => {
    const termId = itemTerm(item, scheme);
    if (termId && starts.at(-1)?.termId !== termId) starts.push({ at, termId });
  });
  return starts;
}
