import type { CourseScale, GradeCutoff, GradingKeyConfig } from "#lib/db/schema";
import { round2 } from "#lib/utils/decimals";

/** A grade label read exactly, decimal comma or dot ("1,3" → 1.3, "2+" → 2); NaN for "A". */
export function gradeNumber(grade: string): number {
  return Number.parseFloat(grade.trim().replace(",", "."));
}

/** A single grade as a whole grade (owner rule: final single grades are never decimals): "2,7" and 2.7 are 3, an exact half goes to the better grade (2,5 → 2, 10,5 points → 11); "2+" keeps its 2; NaN for "A". */
export function wholeGrade(grade: string | number, scale: CourseScale): number {
  const value = typeof grade === "number" ? grade : gradeNumber(grade);
  if (!Number.isFinite(value)) return Number.NaN;
  // round2 first, so a sum like 2.4999999 still counts as a half.
  const exact = round2(value);
  return scale === "grades" ? Math.ceil(exact - 0.5) : Math.floor(exact + 0.5);
}

/** The scale a key grades in: points when any grade is a number above 6. */
export function keyScale(key: GradingKeyConfig | undefined): CourseScale {
  return (key?.cutoffs ?? []).some((c) => gradeNumber(c.grade) > 6) ? "points15" : "grades";
}

export const DEFAULT_CUTOFFS_LINEAR_50: GradeCutoff[] = [
  { grade: "1", label: "Sehr gut", minPercentage: 87.5 },
  { grade: "2", label: "Gut", minPercentage: 75 },
  { grade: "3", label: "Befriedigend", minPercentage: 62.5 },
  { grade: "4", label: "Ausreichend", minPercentage: 50 },
  { grade: "5", label: "Mangelhaft", minPercentage: 25 },
  { grade: "6", label: "Ungenügend", minPercentage: 0 },
];

export const DEFAULT_CUTOFFS_LINEAR_40: GradeCutoff[] = [
  { grade: "1", label: "Sehr gut", minPercentage: 85 },
  { grade: "2", label: "Gut", minPercentage: 70 },
  { grade: "3", label: "Befriedigend", minPercentage: 55 },
  { grade: "4", label: "Ausreichend", minPercentage: 40 },
  { grade: "5", label: "Mangelhaft", minPercentage: 20 },
  { grade: "6", label: "Ungenügend", minPercentage: 0 },
];

export const DEFAULT_CUTOFFS_EVEN_SPLIT: GradeCutoff[] = [
  { grade: "1", label: "Sehr gut", minPercentage: 83.33 },
  { grade: "2", label: "Gut", minPercentage: 66.66 },
  { grade: "3", label: "Befriedigend", minPercentage: 50 },
  { grade: "4", label: "Ausreichend", minPercentage: 33.33 },
  { grade: "5", label: "Mangelhaft", minPercentage: 16.66 },
  { grade: "6", label: "Ungenügend", minPercentage: 0 },
];

/** The exam's key, or the linear-50 default when it has none. */
export function effectiveGradingKey(
  keyConfig?: GradingKeyConfig,
): GradingKeyConfig {
  if (!keyConfig?.cutoffs || keyConfig.cutoffs.length === 0) {
    return {
      preset: "linear_50",
      cutoffs: structuredClone(DEFAULT_CUTOFFS_LINEAR_50),
    };
  }
  return keyConfig;
}

/** Whether hand-edited cutoffs make a usable key: each between 0 and 100, best grade first, falling strictly. */
export function cutoffsValid(cutoffs: readonly GradeCutoff[]): boolean {
  return cutoffs.every(
    (c, i) => Number.isFinite(c.minPercentage) && c.minPercentage >= 0 && c.minPercentage <= 100 && (i === 0 || c.minPercentage < cutoffs[i - 1].minPercentage)
  );
}

/** Best grade first. */
function sortedCutoffs(cutoffs: GradeCutoff[]): GradeCutoff[] {
  return [...cutoffs].sort((a, b) => b.minPercentage - a.minPercentage);
}

/** Cutoff index a percentage reaches; rounded to 2 decimals first (35/40 is 87.4999… in floats). */
function cutoffIndex(sorted: GradeCutoff[], percentage: number): number {
  const value = round2(percentage);
  const idx = sorted.findIndex((cutoff) => value >= cutoff.minPercentage);
  return idx === -1 ? sorted.length - 1 : idx;
}

/** Lowest two-decimal percentage reaching a cutoff under `cutoffIndex`'s rounding (hand-typed 33.333 becomes 33.34). The epsilon absorbs float noise (16.66 * 100 = 1666.0000000000002). */
export function cutoffThreshold(minPercentage: number): number {
  return Math.ceil(minPercentage * 100 - 1e-6) / 100;
}

/** One row of a printed or shown grading key: the rounded threshold and, with a maximum, the points it takes. */
export interface GradingKeyRow {
  grade: string;
  label: string;
  minPercent: number;
  /** Null when the maximum is unknown (several versions without a default maximum). */
  minPoints: number | null;
}

/** The key best grade first, as the summary PDF and the student's result page show it. */
export function gradingKeyRows(keyConfig: GradingKeyConfig | undefined, maxPoints: number | null): GradingKeyRow[] {
  return sortedCutoffs(effectiveGradingKey(keyConfig).cutoffs).map(({ grade, label, minPercentage }) => {
    const minPercent = cutoffThreshold(minPercentage);
    return { grade, label, minPercent, minPoints: maxPoints === null ? null : Math.round(maxPoints * minPercent) / 100 };
  });
}

const GRADE_COLOR_RAMP = 6;

/** A soft fill in a grade colour: light enough that text in the content colour stays readable on it in both themes. */
export const gradeTint = (color: string): string => `color-mix(in oklab, ${color} 22%, transparent)`;

/** CSS colour token for the `index`-th of `total` best-first buckets on the 6-step `--color-grade-1..6` ramp; keys with a different row count are scaled by position. */
export function gradeColorVar(index: number, total: number): string {
  const step =
    total <= 1
      ? 0
      : Math.round((index / (total - 1)) * (GRADE_COLOR_RAMP - 1));
  return `var(--color-grade-${step + 1})`;
}

/** Colour token for a percentage under a grading key. A range takes the grade of its *lower* bound, so a bin straddling a cutoff gets the lower grade. */
export function gradeColorForPercentage(
  percentage: number,
  keyConfig?: GradingKeyConfig,
): string {
  const sorted = sortedCutoffs(effectiveGradingKey(keyConfig).cutoffs);
  return gradeColorVar(cutoffIndex(sorted, percentage), sorted.length);
}

export function getPresetCutoffs(
  preset: GradingKeyConfig["preset"],
): GradeCutoff[] {
  switch (preset) {
    case "linear_50":
      return structuredClone(DEFAULT_CUTOFFS_LINEAR_50);
    case "linear_40":
      return structuredClone(DEFAULT_CUTOFFS_LINEAR_40);
    case "even_split":
      return structuredClone(DEFAULT_CUTOFFS_EVEN_SPLIT);
    case "custom":
    default:
      return structuredClone(DEFAULT_CUTOFFS_LINEAR_50);
  }
}

/**
 * Calculate grade from a raw percentage (0-100) using the grading key.
 */
export function calculateGradeFromPercentage(
  percentage: number,
  keyConfig?: GradingKeyConfig,
): { grade: string; label: string } | null {
  const sorted = sortedCutoffs(effectiveGradingKey(keyConfig).cutoffs);
  const cutoff = sorted[cutoffIndex(sorted, percentage)];
  return cutoff ? { grade: cutoff.grade, label: cutoff.label } : null;
}

export interface GradeDetail {
  grade: string;
  label: string;
  minPercentage: number;
  minPoints: number;
  nextHigher?: {
    grade: string;
    label: string;
    pointsNeeded: number;
  };
  nextLower?: {
    grade: string;
    label: string;
    pointsBuffer: number;
  };
}

export function calculateGradeDetail(
  score: number,
  maxPoints: number,
  keyConfig?: GradingKeyConfig,
): GradeDetail | null {
  if (!keyConfig?.cutoffs || keyConfig.cutoffs.length === 0 || maxPoints <= 0) {
    return null;
  }

  const sorted = sortedCutoffs(keyConfig.cutoffs);
  const currIdx = cutoffIndex(sorted, (score / maxPoints) * 100);

  const currentCutoff = sorted[currIdx];
  const currentMinPoints = (currentCutoff.minPercentage / 100) * maxPoints;

  let nextHigher: GradeDetail["nextHigher"] = undefined;
  if (currIdx > 0) {
    const higherCutoff = sorted[currIdx - 1];
    const higherMinPoints = (higherCutoff.minPercentage / 100) * maxPoints;
    const pointsNeeded = Math.max(
      0,
      round2(higherMinPoints - score),
    );
    nextHigher = {
      grade: higherCutoff.grade,
      label: higherCutoff.label,
      pointsNeeded,
    };
  }

  let nextLower: GradeDetail["nextLower"] = undefined;
  if (currIdx < sorted.length - 1) {
    const lowerCutoff = sorted[currIdx + 1];
    const pointsBuffer = Math.max(
      0,
      round2(score - currentMinPoints),
    );
    nextLower = {
      grade: lowerCutoff.grade,
      label: lowerCutoff.label,
      pointsBuffer,
    };
  }

  return {
    grade: currentCutoff.grade,
    label: currentCutoff.label,
    minPercentage: currentCutoff.minPercentage,
    minPoints: currentMinPoints,
    nextHigher,
    nextLower,
  };
}

export interface GradeDistributionBucket {
  grade: string;
  label: string;
  count: number;
  /** Subset of `count` whose submission is not fully graded yet. */
  provisionalCount: number;
  minPercentage: number;
}

/** One bucket per cutoff (best first), including grades nobody reached. */
export function calculateGradeDistribution(
  percentages: number[],
  keyConfig?: GradingKeyConfig,
  provisionalFlags: boolean[] = [],
): GradeDistributionBucket[] {
  const sorted = sortedCutoffs(effectiveGradingKey(keyConfig).cutoffs);
  const buckets = sorted.map(({ grade, label, minPercentage }) => ({
    grade,
    label,
    minPercentage,
    count: 0,
    provisionalCount: 0,
  }));

  // By index, not grade string: a custom key may label two brackets alike.
  percentages.forEach((p, i) => {
    const bucket = buckets[cutoffIndex(sorted, p)];
    bucket.count++;
    if (provisionalFlags[i]) bucket.provisionalCount++;
  });
  return buckets;
}

/** The key's grade per result, read exactly (statistics keep decimal labels; whole grades are a gradebook rule); NaN for "A"/"B". */
function numericGrades(
  percentages: number[],
  keyConfig?: GradingKeyConfig,
): number[] {
  return percentages.map((p) =>
    gradeNumber(calculateGradeFromPercentage(p, keyConfig)?.grade ?? ""),
  );
}

/** Class average of the grades themselves (Notendurchschnitt), not of the percentages. */
export function calculateClassGradeAverage(
  percentages: number[],
  keyConfig?: GradingKeyConfig,
): number | null {
  const numeric = numericGrades(percentages, keyConfig).filter(
    (g) => !Number.isNaN(g),
  );
  if (numeric.length === 0) return null;
  return (
    Math.round((numeric.reduce((a, b) => a + b, 0) / numeric.length) * 100) /
    100
  );
}

/** Pass test for the key's scale: German 1–6 grades (best lowest) pass at 4, Oberstufe 0–15 points (best highest) at 5; null for any other scale. */
function passTest(
  keyConfig?: GradingKeyConfig,
): ((grade: number) => boolean) | null {
  const grades = sortedCutoffs(effectiveGradingKey(keyConfig).cutoffs)
    .map((c) => gradeNumber(c.grade))
    .filter((g) => !Number.isNaN(g));
  if (grades.length === 0) return null;
  const ascending = grades.every((g, i) => i === 0 || g >= grades[i - 1]);
  const descending = grades.every((g, i) => i === 0 || g <= grades[i - 1]);
  const min = Math.min(...grades);
  const max = Math.max(...grades);
  if (ascending && min >= 1 && max <= 6) return (g) => g <= 4;
  if (descending && !ascending && min >= 0 && max <= 15) return (g) => g >= 5;
  return null;
}

/** Share (0–1) of numerically graded results that pass (`passTest`); null when the key's scale has no known pass line or no result has a numeric grade. */
export function calculatePassRate(
  percentages: number[],
  keyConfig?: GradingKeyConfig,
): number | null {
  const passes = passTest(keyConfig);
  if (!passes) return null;
  const grades = numericGrades(percentages, keyConfig).filter(
    (g) => !Number.isNaN(g),
  );
  if (grades.length === 0) return null;
  return grades.filter(passes).length / grades.length;
}

/** Borderline windows in points: `'+'` at most `plus` short of the next grade, `'-'` at most `minus` above its own lower boundary (inclusive). */
export const BORDERLINE_MARGINS = { plus: 0.75, minus: 0.5 };

export interface BorderlineCase {
  submissionId: string;
  grade: string;
  label: string;
  /** Index of the grade in the key, best first (for its colour). */
  gradeIndex: number;
  gradeCount: number;
  /** `'+'`: within `BORDERLINE_MARGINS.plus` of the next better grade; `'-'`: within `.minus` above its own lower boundary. A very narrow grade can be on both lists. */
  side: "+" | "-";
  /** Points achieved (so far, while provisional). */
  points: number;
  /** The boundary in points, and the grade that starts there: the next better grade for `'+'`, the result's own for `'-'`. */
  boundaryPoints: number;
  boundaryGrade: string;
  /** Distance to that boundary in points, always positive for `'+'` and ≥ 0 for `'-'`. */
  distance: number;
  percentage: number;
  /** Points the result is measured against: the exam total, or the graded exercises so far. */
  maxPoints: number;
  isComplete: boolean;
}

interface BorderlineInput {
  submissionId: string;
  percentage: number;
  gradedPoints: number;
  gradedMaxPoints: number;
  isComplete: boolean;
}

/** Results within the borderline windows (`BORDERLINE_MARGINS`) of a grade boundary, closest first. Points use the result's own basis (`gradedMaxPoints`). Best grade has no `'+'`, worst no `'-'`. */
export function borderlineCases(
  results: BorderlineInput[],
  keyConfig?: GradingKeyConfig,
  margins = BORDERLINE_MARGINS,
): BorderlineCase[] {
  const sorted = sortedCutoffs(effectiveGradingKey(keyConfig).cutoffs);
  const boundary = (idx: number, max: number) =>
    (cutoffThreshold(sorted[idx].minPercentage) / 100) * max;
  const cases: BorderlineCase[] = [];
  for (const r of results) {
    if (!(r.gradedMaxPoints > 0)) continue; // NOSONAR: negation also skips NaN
    const idx = cutoffIndex(sorted, r.percentage);
    const base = {
      submissionId: r.submissionId,
      grade: sorted[idx].grade,
      label: sorted[idx].label,
      gradeIndex: idx,
      gradeCount: sorted.length,
      percentage: r.percentage,
      points: round2(r.gradedPoints),
      maxPoints: r.gradedMaxPoints,
      isComplete: r.isComplete,
    };
    if (idx > 0) {
      const at = round2(boundary(idx - 1, r.gradedMaxPoints));
      const missing = round2(at - r.gradedPoints);
      if (missing > 0 && missing <= margins.plus) {
        cases.push({ ...base, side: "+", distance: missing, boundaryPoints: at, boundaryGrade: sorted[idx - 1].grade });
      }
    }
    if (idx < sorted.length - 1) {
      const at = round2(boundary(idx, r.gradedMaxPoints));
      const spare = round2(r.gradedPoints - at);
      if (spare >= 0 && spare <= margins.minus) {
        cases.push({ ...base, side: "-", distance: spare, boundaryPoints: at, boundaryGrade: sorted[idx].grade });
      }
    }
  }
  return cases.sort((a, b) => a.distance - b.distance);
}
