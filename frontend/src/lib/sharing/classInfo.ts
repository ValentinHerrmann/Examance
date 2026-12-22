/** What a student's result page may show about the class (issue #413): the grading key and aggregates, never a per-student value. */
import { cutoffThreshold, gradingKeyRows } from '#lib/analytics/gradingKey';
import { summarizeExam } from '#lib/analytics/stats';
import type { ComputedResults } from '#lib/analytics/examResults';
import type { GradingKeyConfig } from '#lib/db/schema';
import type { ShareClassStats, ShareHeader } from './shareCrypto';

export interface ClassInfoChoice {
  includeGradingKey: boolean;
  includeStats: boolean;
}

/** Below this many fully graded papers the share options warn; the teacher still decides. */
export const FEW_STATS_PAPERS = 5;

/** How many fully graded papers class statistics would cover; 0 means they cannot be shared yet. */
export function classStatsCount(computed: ComputedResults): number {
  return computed.stats.results.filter((r) => r.isComplete).length;
}

/** Aggregates of the fully graded papers only, so partial grading never reaches students as final. */
function classStats(gradingKey: GradingKeyConfig | undefined, computed: ComputedResults, maxPoints: number | null): ShareClassStats | null {
  const stats = summarizeExam(computed.stats.results.filter((r) => r.isComplete), gradingKey);
  if (!stats.summary) return null;
  // With versions of different maxima, raw points don't add up: scale the class's mean percentage to this student's maximum.
  let meanPoints = stats.meanPoints;
  if (new Set(computed.maxPointsByVersion?.values()).size > 1) meanPoints = maxPoints === null ? null : Math.round(stats.summary.mean * maxPoints) / 100;
  return {
    count: stats.results.length,
    meanPoints,
    maxPoints,
    gradeAverage: stats.gradeAverage,
    grades: stats.gradeBuckets.map(({ grade, label, count, minPercentage }) => ({ grade, label, count, minPercentage: cutoffThreshold(minPercentage) })),
  };
}

/** The header fields for one student; *versionId* picks the maximum of the version they wrote. */
export function shareClassInfo(
  gradingKey: GradingKeyConfig | undefined,
  computed: ComputedResults,
  versionId: string | null | undefined,
  choice: ClassInfoChoice
): Pick<ShareHeader, 'gradingKey' | 'classStats'> {
  const maxPoints = (versionId ? computed.maxPointsByVersion?.get(versionId) : undefined) ?? computed.totalMaxPoints;
  const stats = choice.includeStats ? classStats(gradingKey, computed, maxPoints) : null;
  return {
    ...(choice.includeGradingKey ? { gradingKey: gradingKeyRows(gradingKey, maxPoints) } : {}),
    ...(stats ? { classStats: stats } : {}),
  };
}
