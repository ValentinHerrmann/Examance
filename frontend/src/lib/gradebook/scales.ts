/** Gradebook scales (issue #375, docs/dev/gradebook.md): what a mark is worth in the course's scale, and how it reads. Pure: no stores, Dexie or API. */
import { calculateGradeFromPercentage, getPresetCutoffs } from '#lib/analytics/gradingKey';
import type { CourseScale, GradeCutoff, GradeEntryRecord, GradeItemRecord, GradeItemScale, GradingKeyConfig, GradingScheme } from '#lib/db/schema';

/** The usual Oberstufe key from percent to points (15 from 95 %, 0 below 20 %). */
export const POINTS15_CUTOFFS: GradeCutoff[] = [95, 90, 85, 80, 75, 70, 65, 60, 55, 50, 45, 40, 33, 27, 20, 0].map((min, i) => ({
  grade: String(15 - i),
  label: String(15 - i),
  minPercentage: min,
}));

/** 15 points are 0.7, 14 are 1, …, 1 point is 5.3, 0 points are 6 (the official equivalence). */
export function pointsToGrade(points: number): number {
  return points <= 0 ? 6 : (17 - points) / 3;
}

/** The inverse of `pointsToGrade`, kept between 0 and 15. */
export function gradeToPoints(grade: number): number {
  return Math.min(15, Math.max(0, 17 - 3 * grade));
}

/** The scale an item's marks are typed in: `course` resolves to the course's. */
export function itemScale(item: Pick<GradeItemRecord, 'scale'>, scheme: Pick<GradingScheme, 'scale'>): Exclude<GradeItemScale, 'course'> {
  return !item.scale || item.scale === 'course' ? scheme.scale : item.scale;
}

/** The key that turns percent into the course scale: the item's own for grades, the Oberstufe key for points. */
export function keyFor(item: Pick<GradeItemRecord, 'gradingKey'>, scale: CourseScale): GradingKeyConfig {
  if (scale === 'points15') return { preset: 'custom', cutoffs: POINTS15_CUTOFFS };
  return item.gradingKey ?? { preset: 'linear_50', cutoffs: getPresetCutoffs('linear_50') };
}

/** A value on one scale in the course's scale. */
export function convert(value: number, from: CourseScale, to: CourseScale): number {
  if (from === to) return value;
  return to === 'grades' ? pointsToGrade(value) : gradeToPoints(value);
}

/** A percentage in the course's scale through *key*; null when the key's grade is no number. */
export function percentToScale(percentage: number, key: GradingKeyConfig, keyScale: CourseScale, to: CourseScale): number | null {
  const grade = Number.parseFloat(calculateGradeFromPercentage(percentage, key)?.grade ?? '');
  return Number.isFinite(grade) ? convert(grade, keyScale, to) : null;
}

/** What an entry counts in the course's scale; null when it does not count (empty, a note-only symbol, no maximum). */
export function entryValue(entry: Pick<GradeEntryRecord, 'value' | 'symbol'>, item: GradeItemRecord, scheme: GradingScheme): number | null {
  const scale = itemScale(item, scheme);
  if (scale === 'symbols') {
    const mapped = scheme.symbols.find((s) => s.symbol === entry.symbol)?.value;
    return typeof mapped === 'number' ? mapped : null;
  }
  if (typeof entry.value !== 'number' || !Number.isFinite(entry.value)) return null;
  if (scale === 'raw') {
    if (!item.maxPoints || item.maxPoints <= 0) return null;
    return percentToScale((entry.value / item.maxPoints) * 100, keyFor(item, scheme.scale), scheme.scale, scheme.scale);
  }
  return convert(entry.value, scale, scheme.scale);
}

/** A grade with its tendency: 1.7 reads "2+", 2.3 "2-", 2.5 "2.5"; plain numbers when there are no tendencies. */
export function formatGrade(value: number, scheme: Pick<GradingScheme, 'tendencies' | 'tendencyStep'>): string {
  const whole = Math.round(value);
  const diff = Math.round((value - whole) * 100) / 100;
  if (diff === 0) return String(whole);
  if (scheme.tendencies && Math.abs(Math.abs(diff) - scheme.tendencyStep) < 0.01) return `${whole}${diff < 0 ? '+' : '-'}`;
  return String(Math.round(value * 100) / 100);
}

/** An average with two decimals (never rounded to a final grade). */
export const formatAverage = (value: number): string => (Math.round(value * 100) / 100).toFixed(2);

/** How an entry reads in its own scale: "2-", "11", "++", "17/20". */
export function formatEntry(entry: Pick<GradeEntryRecord, 'value' | 'symbol'>, item: GradeItemRecord, scheme: GradingScheme): string {
  const scale = itemScale(item, scheme);
  if (scale === 'symbols') return entry.symbol ?? '';
  if (typeof entry.value !== 'number') return '';
  if (scale === 'raw') return `${entry.value}/${item.maxPoints ?? '?'}`;
  if (scale === 'grades') return formatGrade(entry.value, scheme);
  return String(entry.value);
}

/** One choice of the value picker. */
export interface ValueChoice {
  label: string;
  value?: number;
  symbol?: string;
}

/** The tap choices of a scale: grades 1–6 (with tendencies when the scheme allows them), 15–0 points or the scheme's symbols; raw points take a number field (empty list). */
export function valueChoices(scale: Exclude<GradeItemScale, 'course'>, scheme: GradingScheme): ValueChoice[] {
  if (scale === 'symbols') return scheme.symbols.map((s) => ({ label: s.symbol, symbol: s.symbol }));
  if (scale === 'points15') return Array.from({ length: 16 }, (_, i) => ({ label: String(15 - i), value: 15 - i }));
  if (scale === 'raw') return [];
  const choices: ValueChoice[] = [];
  for (let g = 1; g <= 6; g++) {
    if (scheme.tendencies && g > 1) choices.push({ label: `${g}+`, value: Math.round((g - scheme.tendencyStep) * 100) / 100 });
    choices.push({ label: String(g), value: g });
    if (scheme.tendencies && g < 6) choices.push({ label: `${g}-`, value: Math.round((g + scheme.tendencyStep) * 100) / 100 });
  }
  return choices;
}

/** Colour step (1 best … 6 worst) of a course-scale value, for the `--color-grade-N` tokens. */
export function gradeStep(value: number, scale: CourseScale): number {
  const grade = scale === 'grades' ? value : pointsToGrade(value);
  return Math.min(6, Math.max(1, Math.round(grade)));
}
