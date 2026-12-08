/** What a student's result page may show about the class (issue #413): the grading key and aggregates, never a per-student value. */
import { gradingKeyRows } from '#lib/analytics/gradingKey';
import type { ComputedResults } from '#lib/analytics/examResults';
import type { GradingKeyConfig } from '#lib/db/schema';
import type { ShareHeader } from './shareCrypto';

export interface ClassInfoChoice {
  includeGradingKey: boolean;
  includeStats: boolean;
}

/** The header fields for one student; *versionId* picks the maximum of the version they wrote. */
export function shareClassInfo(
  gradingKey: GradingKeyConfig | undefined,
  computed: ComputedResults,
  versionId: string | null | undefined,
  choice: ClassInfoChoice
): Pick<ShareHeader, 'gradingKey' | 'classStats'> {
  const maxPoints = (versionId ? computed.maxPointsByVersion?.get(versionId) : undefined) ?? computed.totalMaxPoints;
  const { stats } = computed;
  return {
    ...(choice.includeGradingKey ? { gradingKey: gradingKeyRows(gradingKey, maxPoints) } : {}),
    ...(choice.includeStats
      ? {
          classStats: {
            count: stats.results.length,
            meanPoints: stats.meanPoints,
            maxPoints,
            gradeAverage: stats.gradeAverage,
            grades: stats.gradeBuckets.map(({ grade, label, count, minPercentage }) => ({ grade, label, count, minPercentage })),
          },
        }
      : {}),
  };
}
