import { describe, it, expect } from 'vitest';
import {
  calculateGradeDetail,
  gradeColorVar,
  gradeColorForPercentage,
  cutoffThreshold,
  calculatePassRate,
  cutoffsValid,
  calculateClassGradeAverage,
  wholeGrade,
  DEFAULT_CUTOFFS_LINEAR_50,
} from '../src/lib/analytics/gradingKey';
import type { GradingKeyConfig } from '../src/lib/db/schema';

describe('gradingKey analytics', () => {
  const config: GradingKeyConfig = {
    preset: 'linear_50',
    cutoffs: DEFAULT_CUTOFFS_LINEAR_50,
  };

  it('calculates grade correctly for top score', () => {
    const detail = calculateGradeDetail(28, 30, config);
    expect(detail).not.toBeNull();
    expect(detail?.grade).toBe('1');
    expect(detail?.label).toBe('Sehr gut');
    expect(detail?.nextHigher).toBeUndefined();
    expect(detail?.nextLower).toBeDefined();
    expect(detail?.nextLower?.grade).toBe('2');
  });

  it('calculates grade detail and margin distances for middle score', () => {
    // 24 / 30 = 80% -> Grade 2 (75% = 22.5 pts). Grade 1 (87.5% = 26.25 pts)
    const detail = calculateGradeDetail(24, 30, config);
    expect(detail).not.toBeNull();
    expect(detail?.grade).toBe('2');
    expect(detail?.label).toBe('Gut');

    // Points needed for Grade 1: 26.25 - 24 = 2.25
    expect(detail?.nextHigher?.grade).toBe('1');
    expect(detail?.nextHigher?.pointsNeeded).toBe(2.25);

    // Buffer above Grade 2 threshold (22.5 pts): 24 - 22.5 = 1.5
    expect(detail?.nextLower?.grade).toBe('3');
    expect(detail?.nextLower?.pointsBuffer).toBe(1.5);
  });

  it('calculates grade detail for lowest score', () => {
    // 5 / 30 = 16.67% -> Grade 6 (< 25%)
    const detail = calculateGradeDetail(5, 30, config);
    expect(detail).not.toBeNull();
    expect(detail?.grade).toBe('6');
  });
});

describe('grade colour ramp', () => {
  const config: GradingKeyConfig = {
    preset: 'linear_50',
    cutoffs: DEFAULT_CUTOFFS_LINEAR_50,
  };

  it('maps a standard 6-row key 1:1 onto the 6-colour ramp', () => {
    expect(gradeColorVar(0, 6)).toBe('var(--color-grade-1)');
    expect(gradeColorVar(5, 6)).toBe('var(--color-grade-6)');
  });

  it('scales a custom key with a different row count onto the same ramp', () => {
    // 4-row key: best -> grade-1, worst -> grade-6, evenly spread in between.
    expect(gradeColorVar(0, 4)).toBe('var(--color-grade-1)');
    expect(gradeColorVar(3, 4)).toBe('var(--color-grade-6)');
  });

  it('picks the colour for a percentage from the grading key', () => {
    expect(gradeColorForPercentage(95, config)).toBe('var(--color-grade-1)');
    expect(gradeColorForPercentage(0, config)).toBe('var(--color-grade-6)');
  });
});

describe('cutoffThreshold', () => {
  it('leaves an already two-decimal threshold unchanged', () => {
    expect(cutoffThreshold(87.5)).toBe(87.5);
    expect(cutoffThreshold(16.66)).toBe(16.66);
    expect(cutoffThreshold(50)).toBe(50);
  });

  it('rounds a finer threshold up to the nearest two-decimal value', () => {
    expect(cutoffThreshold(33.333)).toBe(33.34);
  });
});

describe('calculatePassRate', () => {
  it('counts grades 1 to 4 as passed on the German 1-6 key', () => {
    // 90 % -> 1, 50 % -> 4, 30 % -> 5, 10 % -> 6
    expect(calculatePassRate([90, 50, 30, 10])).toBe(0.5);
  });

  it('counts 5 points or more as passed on a 0-15 point key', () => {
    const points: GradingKeyConfig = {
      preset: 'custom',
      cutoffs: Array.from({ length: 16 }, (_, i) => ({
        grade: String(15 - i),
        label: String(15 - i),
        minPercentage: i === 15 ? 0 : 95 - i * 5,
      })),
    };
    // 95 % -> 15, 75 % -> 11, 45 % -> 5, 20 % -> 0
    expect(calculatePassRate([95, 75, 45, 20], points)).toBe(0.75);
  });

  it('leaves non-numeric grades out of the denominator', () => {
    const mixed: GradingKeyConfig = {
      preset: 'custom',
      cutoffs: [
        { grade: '1', label: 'Top', minPercentage: 80 },
        { grade: '4', label: 'Ok', minPercentage: 50 },
        { grade: 'X', label: 'Fail', minPercentage: 0 },
      ],
    };
    expect(calculatePassRate([90, 60, 10], mixed)).toBe(1);
  });

  it('returns null for a key without a known pass line', () => {
    const letters: GradingKeyConfig = {
      preset: 'custom',
      cutoffs: [
        { grade: 'A', label: 'A', minPercentage: 50 },
        { grade: 'B', label: 'B', minPercentage: 0 },
      ],
    };
    expect(calculatePassRate([90, 10], letters)).toBeNull();
  });
});

describe('cutoffsValid (issue #469)', () => {
  const key = (...p: number[]) => p.map((minPercentage, i) => ({ grade: String(i + 1), label: '', minPercentage }));

  it('accepts the presets', () => {
    expect(cutoffsValid(DEFAULT_CUTOFFS_LINEAR_50)).toBe(true);
  });

  it('rejects cutoffs out of order, equal, out of range or not a number', () => {
    expect(cutoffsValid(key(80, 90, 0))).toBe(false);
    expect(cutoffsValid(key(80, 80, 0))).toBe(false);
    expect(cutoffsValid(key(120, 50, 0))).toBe(false);
    expect(cutoffsValid(key(80, 50, -5))).toBe(false);
    expect(cutoffsValid(key(80, Number.NaN, 0))).toBe(false);
  });
});

describe('wholeGrade (#467)', () => {
  it('rounds to a whole grade, an exact half to the better one', () => {
    expect(wholeGrade('2,5', 'grades')).toBe(2);
    expect(wholeGrade('2,7', 'grades')).toBe(3);
    expect(wholeGrade('1,5', 'grades')).toBe(1);
    expect(wholeGrade(2.5, 'grades')).toBe(2);
    expect(wholeGrade('10,5', 'points15')).toBe(11);
    expect(wholeGrade('10.4', 'points15')).toBe(10);
    expect(wholeGrade('2+', 'grades')).toBe(2);
    expect(wholeGrade('A', 'grades')).toBeNaN();
  });

  it('averages the exact grades of a key with decimal labels', () => {
    const key: GradingKeyConfig = { preset: 'custom', cutoffs: [{ grade: '1,5', label: '1,5', minPercentage: 90 }, { grade: '2.7', label: '2,7', minPercentage: 50 }, { grade: '6', label: '6', minPercentage: 0 }] };
    expect(calculateClassGradeAverage([95, 60], key)).toBeCloseTo(2.1);
  });

  it('fails a decimal label past the pass line', () => {
    const key: GradingKeyConfig = { preset: 'custom', cutoffs: [{ grade: '1,3', label: '1,3', minPercentage: 90 }, { grade: '4,5', label: '4,5', minPercentage: 50 }, { grade: '6', label: '6', minPercentage: 0 }] };
    expect(calculatePassRate([95, 60], key)).toBe(0.5);
  });
});
