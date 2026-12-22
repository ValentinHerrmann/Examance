import { describe, expect, it } from 'vitest';
import { summarizeExam, type ExamResult } from '#lib/analytics/stats';
import type { ComputedResults } from '#lib/analytics/examResults';
import { classStatsCount, shareClassInfo } from '#lib/sharing/classInfo';

const result = (submissionId: string, percentage: number, points: number, isComplete = true): ExamResult => ({
  submissionId,
  percentage,
  gradedCount: 1,
  totalCount: 1,
  isComplete,
  gradedPoints: points,
  gradedMaxPoints: 40,
});

const computed = (): ComputedResults => ({
  stats: summarizeExam([result('a', 90, 36), result('b', 55, 22)]),
  totalMaxPoints: 40,
  maxPointsByVersion: new Map([['v2', 20]]),
});

describe('class info on the student page (issue #413)', () => {
  it('adds nothing unless the teacher ticked it', () => {
    expect(shareClassInfo(undefined, computed(), null, { includeGradingKey: false, includeStats: false })).toEqual({});
  });

  it("prints the key's points for the student's own version", () => {
    const { gradingKey } = shareClassInfo(undefined, computed(), 'v2', { includeGradingKey: true, includeStats: false });
    expect(gradingKey?.[0]).toEqual({ grade: '1', label: 'Sehr gut', minPercent: 87.5, minPoints: 17.5 });
    const fallback = shareClassInfo(undefined, computed(), 'unknown', { includeGradingKey: true, includeStats: false });
    expect(fallback.gradingKey?.[0].minPoints).toBe(35);
  });

  it('shares aggregates only, never a per-student value', () => {
    const { classStats } = shareClassInfo(undefined, computed(), null, { includeGradingKey: false, includeStats: true });
    expect(classStats?.count).toBe(2);
    expect(classStats?.grades.reduce((n, g) => n + g.count, 0)).toBe(2);
    expect(JSON.stringify(classStats)).not.toContain('"a"');
    expect(new Set(Object.keys(classStats ?? {}))).toEqual(new Set(['count', 'meanPoints', 'maxPoints', 'gradeAverage', 'grades']));
  });

  it('counts only fully graded papers', () => {
    const partial: ComputedResults = { stats: summarizeExam([result('a', 90, 36), result('b', 10, 4, false)]), totalMaxPoints: 40 };
    const { classStats } = shareClassInfo(undefined, partial, null, { includeGradingKey: false, includeStats: true });
    expect(classStats?.count).toBe(1);
    expect(classStats?.meanPoints).toBe(36);
    const none: ComputedResults = { stats: summarizeExam([result('b', 10, 4, false)]), totalMaxPoints: 40 };
    expect(classStatsCount(partial)).toBe(1);
    expect(classStatsCount(none)).toBe(0);
    expect(shareClassInfo(undefined, none, null, { includeGradingKey: false, includeStats: true })).toEqual({});
  });

  it("scales the mean to the student's version when the maxima differ", () => {
    const mixed: ComputedResults = { stats: summarizeExam([result('a', 75, 30), result('b', 75, 15)]), totalMaxPoints: 40, maxPointsByVersion: new Map([['v1', 40], ['v2', 20]]) };
    expect(shareClassInfo(undefined, mixed, 'v2', { includeGradingKey: false, includeStats: true }).classStats?.meanPoints).toBe(15);
    expect(shareClassInfo(undefined, mixed, 'v1', { includeGradingKey: false, includeStats: true }).classStats?.meanPoints).toBe(30);
  });
});
