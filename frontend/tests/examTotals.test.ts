import { describe, expect, it } from 'vitest';
import { completeTotal, examTotals, sumMaxPoints, sumScores } from '../src/lib/grading/examTotals';
import { formatSignedScore } from '../src/lib/grading/omrOverlay';
import { formatPoints, round2 } from '../src/lib/utils/decimals';
import { variantPoints } from '../src/lib/latex/scoreParser';
import type { GradingKeyConfig } from '../src/lib/db/schema';

const gradingKey = {
  cutoffs: [
    { grade: '1', label: 'sehr gut', minPercentage: 85 },
    { grade: '2', label: 'gut', minPercentage: 70 },
    { grade: '6', label: 'ungenügend', minPercentage: 0 },
  ],
} as unknown as GradingKeyConfig;
const exercises = [{ maxPoints: 4 }, { maxPoints: 6 }, { maxPoints: null }];

describe('round2 / formatPoints (#485)', () => {
  it('rounds to two decimals', () => {
    expect(String(round2(0.1 + 0.2))).toBe('0.3');
    expect(String(round2(2.345))).toBe('2.35');
  });

  it('prints points with a decimal comma, rounded, so float noise never reaches a scan or PDF', () => {
    expect(formatPoints(7)).toBe('7');
    expect(formatPoints(2.5)).toBe('2,5');
    expect(formatPoints(0.1 + 0.2)).toBe('0,3');
    expect(formatSignedScore(-(0.1 + 0.2))).toBe('-0,3');
    expect(formatSignedScore(1)).toBe('+1');
  });
});

describe('exam totals (#485)', () => {
  it('sums maxima with a missing one as 0', () => {
    expect(sumMaxPoints(exercises)).toBe(10);
  });

  it('sums scores rounded, ungraded and NaN as 0', () => {
    expect(String(sumScores([0.1, 0.2, null, undefined, Number.NaN]))).toBe('0.3');
  });

  it('gives a complete total only when every score is a number', () => {
    expect(completeTotal([1, 2.25])).toBe(3.25);
    expect(completeTotal([1, null])).toBeUndefined();
    expect(completeTotal([1, Number.NaN])).toBeUndefined();
    expect(completeTotal([])).toBeUndefined();
  });

  it('projects the grade from the graded exercises and gives the final grade only when complete', () => {
    const partial = examTotals(exercises.slice(0, 2), [4, null], gradingKey);
    expect(partial).toMatchObject({ gradedCount: 1, isComplete: false, score: 4, maxPoints: 10, gradedMaxPoints: 4, grade: null });
    expect(partial.gradeSoFar?.grade).toBe('1');

    const done = examTotals(exercises.slice(0, 2), [4, 3], gradingKey);
    expect(done).toMatchObject({ gradedCount: 2, isComplete: true, score: 7, gradedMaxPoints: 10 });
    expect(done.grade?.grade).toBe('2');
  });

  it('has no grade without a key or without any graded exercise', () => {
    expect(examTotals(exercises, [1, 2, 0]).grade).toBeNull();
    expect(examTotals(exercises, [null, null, null], gradingKey).gradeSoFar).toBeNull();
    expect(examTotals([], [], gradingKey).isComplete).toBe(false);
  });
});

describe('variantPoints (#485)', () => {
  it('prefers the LaTeX score and falls back to the stored maximum', () => {
    expect(variantPoints({ latexBody: String.raw`\begin{Aufgabe}[3] x \end{Aufgabe}`, maxPoints: 9 })).toBe(3);
    expect(variantPoints({ latexBody: null, maxPoints: 9 })).toBe(9);
    expect(variantPoints({})).toBe(0);
  });
});
