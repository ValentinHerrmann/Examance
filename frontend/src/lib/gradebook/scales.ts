/** Gradebook scales (issue #375, docs/dev/gradebook.md): what a mark is worth in the course's scale, and how it reads. Pure: no stores, Dexie or API. */
import { calculateGradeFromPercentage, getPresetCutoffs, wholeGrade } from '#lib/analytics/gradingKey';
import { parseDecimal } from '#lib/utils/parseDecimal';
import type { CourseScale, GradeCutoff, GradeEntryRecord, GradeItemRecord, GradeItemScale, GradeTendency, GradingKeyConfig, GradingScheme } from '#lib/db/schema';
import { round2 } from '#lib/utils/decimals';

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

/** The scale an item's marks are typed in: the old one while a change between grades and points still converts the item, else its own or the course's. */
export function itemScale(item: Pick<GradeItemRecord, 'scale' | 'convertFrom'>, scheme: Pick<GradingScheme, 'scale'>): Exclude<GradeItemScale, 'course'> {
  const target = targetScale(item, scheme);
  return item.convertFrom && isCourseScale(target) ? item.convertFrom : target;
}

/** The course scale an item's marks are on now (a pending conversion's source included); undefined without a scheme or off the course scales. */
export function itemCourseScale(item: Pick<GradeItemRecord, 'scale' | 'convertFrom'>, scheme: Pick<GradingScheme, 'scale'> | null | undefined): CourseScale | undefined {
  const scale = scheme ? itemScale(item, scheme) : undefined;
  return scale && isCourseScale(scale) ? scale : undefined;
}

/** The scale an item's marks end up in once any conversion is done: its own, or the course's. */
export function targetScale(item: Pick<GradeItemRecord, 'scale'>, scheme: Pick<GradingScheme, 'scale'>): Exclude<GradeItemScale, 'course'> {
  return item.scale && item.scale !== 'course' ? item.scale : scheme.scale;
}

/** Whether *value* lies on the course scale: grades 1–6, points 0–15 (#467). */
export const inScaleRange = (value: number, scale: CourseScale): boolean => (scale === 'points15' ? value >= 0 && value <= 15 : value >= 1 && value <= 6);

/** Whether marks on one scale can be converted to the other: only between grades and 0–15 points (the official table). */
export const isCourseScale = (scale: GradeItemScale): scale is CourseScale => scale === 'grades' || scale === 'points15';

/** Whether an item's marks follow the course scale (and so are converted when it changes). */
export const followsCourseScale = (item: Pick<GradeItemRecord, 'scale' | 'type'>): boolean => item.type !== 'exam' && (!item.scale || item.scale === 'course');

/** A tendency is one point on the 15-point scale. */
const TENDENCY_POINTS: Record<GradeTendency, number> = { '+': 1, '-': -1 };
const POINTS_TENDENCY = new Map<number, GradeTendency>([[1, '+'], [-1, '-']]);

/** A course-scale mark on the other course scale by the official table (12 points = 2+, 2- = 10 points); symbols and empty marks stay as they are. */
export function convertMark(mark: Pick<GradeEntryRecord, 'value' | 'tendency'>, from: CourseScale, to: CourseScale, tendencies: boolean): Pick<GradeEntryRecord, 'value' | 'tendency'> {
  if (from === to || typeof mark.value !== 'number') return { value: mark.value, tendency: mark.tendency };
  if (to === 'points15') {
    if (!Number.isInteger(mark.value)) return { value: Math.round(gradeToPoints(mark.value)), tendency: undefined };
    const shift = mark.tendency ? TENDENCY_POINTS[mark.tendency] : 0;
    // Shift before clamping: 6+ is still 0 points (17 - 18 + 1).
    return { value: Math.min(15, Math.max(0, 17 - 3 * mark.value + shift)), tendency: undefined };
  }
  const points = Math.min(15, Math.max(0, Math.round(mark.value)));
  if (points === 0) return { value: 6, tendency: undefined };
  const grade = Math.round(pointsToGrade(points));
  const diff = points - gradeToPoints(grade);
  const tendency = POINTS_TENDENCY.get(Math.sign(diff));
  // No 1+ (15 points) and no 6-.
  return { value: grade, tendency: tendencies && !(grade === 1 && tendency === '+') ? tendency : undefined };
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

/** A grade label of a key on *from* as a whole grade on *to* (whole before and after converting); NaN when the label is no number. */
export function labelToScale(label: string, from: CourseScale, to: CourseScale): number {
  const grade = wholeGrade(label, from);
  return Number.isFinite(grade) ? wholeGrade(convert(grade, from, to), to) : Number.NaN;
}

/** A percentage in the course's scale through *key*; null when the key's grade is no number. */
export function percentToScale(percentage: number, key: GradingKeyConfig, keyScale: CourseScale, to: CourseScale): number | null {
  const grade = labelToScale(calculateGradeFromPercentage(percentage, key)?.grade ?? '', keyScale, to);
  return Number.isFinite(grade) ? grade : null;
}

/** One mark as picked or typed: a value with an optional tendency, or a symbol; `takenFrom` only from a participation take-over (issue #389). */
export type Mark = Pick<GradeEntryRecord, 'value' | 'symbol' | 'tendency' | 'takenFrom'>;

/** What an entry counts in the course's scale (a tendency never counts); null when it does not count (empty, a note-only symbol, no maximum). */
export function entryValue(entry: Mark, item: GradeItemRecord, scheme: GradingScheme): number | null {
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
  // A grade converted from another scale counts whole, like an exam's grade (`labelToScale`).
  return scale === scheme.scale ? entry.value : wholeGrade(convert(entry.value, scale, scheme.scale), scheme.scale);
}

/** A grade as typed: "2", "2+" with its tendency, "2.5" with up to two decimals. */
export function formatGrade(value: number, tendency?: GradeTendency): string {
  const rounded = round2(value);
  return Number.isInteger(rounded) && tendency ? `${rounded}${tendency}` : String(rounded);
}

/** An average with two decimals (never rounded to a final grade). */
export const formatAverage = (value: number): string => round2(value).toFixed(2);

/** How an entry reads in its own scale: "2-", "11", "++", "17/20". */
export function formatEntry(entry: Mark, item: GradeItemRecord, scheme: GradingScheme): string {
  const scale = itemScale(item, scheme);
  if (scale === 'symbols') return entry.symbol ?? '';
  if (typeof entry.value !== 'number') return '';
  if (scale === 'raw') return `${entry.value}/${item.maxPoints ?? '?'}`;
  if (scale === 'grades') return formatGrade(entry.value, scheme.tendencies ? entry.tendency : undefined);
  return String(entry.value);
}

/** What the value picker offers for a scale: digits 1–6 (plus tendencies), point groups, the scheme's symbols, or a number field for raw points. */
export type PickerModel =
  | { kind: 'grades'; digits: number[]; tendencies: boolean }
  | { kind: 'points'; groups: number[][] }
  | { kind: 'symbols'; symbols: string[] }
  | { kind: 'raw' };

/** The official point groups of one grade each: 15–13 … 3–1, then 0. */
const POINT_GROUPS = [[15, 14, 13], [12, 11, 10], [9, 8, 7], [6, 5, 4], [3, 2, 1], [0]];

export function pickerModel(scale: Exclude<GradeItemScale, 'course'>, scheme: Pick<GradingScheme, 'tendencies' | 'symbols'>): PickerModel {
  if (scale === 'symbols') return { kind: 'symbols', symbols: scheme.symbols.map((s) => s.symbol) };
  if (scale === 'points15') return { kind: 'points', groups: POINT_GROUPS.map((g) => [...g]) };
  if (scale === 'raw') return { kind: 'raw' };
  return { kind: 'grades', digits: [1, 2, 3, 4, 5, 6], tendencies: scheme.tendencies };
}

/** Whether a whole grade takes this tendency: there is no 1+ and no 6-. */
export const tendencyAllowed = (grade: number, tendency: GradeTendency): boolean => (tendency === '+' ? grade > 1 : grade < 6) && Number.isInteger(grade);

/** A typed grade: a digit with an optional tendency ("2-") or a decimal between 1 and 6, stored as a whole grade (2,5 → 2, 2,7 → 3). */
function parseGrade(raw: string, tendencies: boolean): Mark | null {
  const m = /^([1-6])\s*([+-])?$/.exec(raw);
  if (!m) {
    const decimal = parseDecimal(raw);
    return decimal !== null && decimal >= 1 && decimal <= 6 ? { value: wholeGrade(decimal, 'grades') } : null;
  }
  const value = Number(m[1]);
  const tendency = m[2] as GradeTendency | undefined;
  if (tendency && !tendencyAllowed(value, tendency)) return null;
  return { value, tendency: tendencies ? tendency : undefined };
}

/** A typed mark: "2-", "2+", "2,5" (stored as 2), "11", "17,5" (raw points up to *maxPoints*) or a symbol; null when it is none on this scale. */
export function parseGradeInput(text: string, scale: Exclude<GradeItemScale, 'course'>, scheme: Pick<GradingScheme, 'tendencies' | 'symbols'>, maxPoints?: number): Mark | null {
  const raw = text.trim().replaceAll(/[\u2212\u2013]/g, '-');
  if (!raw) return null;
  if (scale === 'symbols') return scheme.symbols.some((s) => s.symbol === raw) ? { symbol: raw } : null;
  if (scale === 'grades') return parseGrade(raw, scheme.tendencies);
  const n = parseDecimal(raw);
  if (n === null || n < 0) return null;
  if (scale === 'points15') return Number.isInteger(n) && n <= 15 ? { value: n } : null;
  return maxPoints === undefined || n <= maxPoints ? { value: n } : null;
}

/** Colour step (1 best … 6 worst) of a course-scale value, for the `--color-grade-N` tokens. */
export function gradeStep(value: number, scale: CourseScale): number {
  const grade = scale === 'grades' ? value : pointsToGrade(value);
  return Math.min(6, Math.max(1, Math.round(grade)));
}
