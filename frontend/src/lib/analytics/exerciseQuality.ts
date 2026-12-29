/** Cross-exam figures per exercise and per variant group for the analytics page; pure. */
import type { ExamExerciseRecord, ExamRecord, ExerciseRecord, ExerciseScoreRecord } from '#lib/db/schema';
import { translate } from '#lib/i18n';
import { compareText } from '#lib/utils/listSort';
import type { ExamRef, ExercisePerformance, VariantDetail, VariantGroupComparison } from './analyticsTypes';
import { FAIRNESS_GAP_PERCENT, PROBLEM_PERCENT } from './versionFairness';

export interface ExerciseQualityInput {
  exams: ExamRecord[];
  deletedExamIds: ReadonlySet<string>;
  exercises: ExerciseRecord[];
  examExercises: Pick<ExamExerciseRecord, 'examId' | 'exerciseId'>[];
  scores: ExerciseScoreRecord[];
  /** Scores of other submissions (stale, orphaned) never count. */
  gradedSubmissionIds: ReadonlySet<string>;
  openable: { has(exerciseId: string): boolean };
}

const percent = (values: number[]) => Math.min(100, Math.max(0, Math.round(values.reduce((a, b) => a + b, 0) / values.length)));

/** Weakest first; rows without a result go last, by name. */
export function byWeakest(a: Pick<ExercisePerformance, 'name' | 'avgScorePercent'>, b: Pick<ExercisePerformance, 'name' | 'avgScorePercent'>): number {
  if (a.avgScorePercent === null && b.avgScorePercent === null) return compareText(a.name, b.name);
  if (a.avgScorePercent === null) return 1;
  if (b.avgScorePercent === null) return -1;
  return a.avgScorePercent - b.avgScorePercent;
}

export function aggregateExercises(input: ExerciseQualityInput): { exerciseStats: ExercisePerformance[]; variantGroups: VariantGroupComparison[] } {
  const examRefs = new Map<string, ExamRef>(
    input.exams.map((e) => [e.id, { id: e.id, title: e.title || e.testart || translate('dashboard.examList.untitledExam'), deleted: input.deletedExamIds.has(e.id) }]),
  );
  const refs = (ids: ReadonlySet<string>) => [...ids].map((id) => examRefs.get(id)!).sort((a, b) => compareText(a.title, b.title));

  const examsByExercise = new Map<string, Set<string>>();
  for (const link of input.examExercises) {
    if (!examRefs.has(link.examId)) continue;
    if (!examsByExercise.has(link.exerciseId)) examsByExercise.set(link.exerciseId, new Set());
    examsByExercise.get(link.exerciseId)!.add(link.examId);
  }
  const examIdsOf = (ex: ExerciseRecord) => {
    const ids = [...(examsByExercise.get(ex.id) ?? [])];
    if (ex.examId && examRefs.has(ex.examId)) ids.push(ex.examId);
    return ids;
  };

  const scoresByExercise = new Map<string, number[]>();
  for (const sc of input.scores) {
    if (typeof sc.score !== 'number' || Number.isNaN(sc.score) || !input.gradedSubmissionIds.has(sc.submissionId)) continue;
    if (!scoresByExercise.has(sc.exerciseId)) scoresByExercise.set(sc.exerciseId, []);
    scoresByExercise.get(sc.exerciseId)!.push(sc.score);
  }
  // One percentage per score, each against its own row's maximum (variants differ); without a positive maximum there is none.
  const percentsOf = (ex: ExerciseRecord) => {
    const max = ex.maxPoints ?? 0;
    return max > 0 ? (scoresByExercise.get(ex.id) ?? []).map((sc) => (sc / max) * 100) : [];
  };

  return { exerciseStats: exerciseRows(), variantGroups: variantRows() };

  function exerciseRows(): ExercisePerformance[] {
    const groups = new Map<string, Omit<ExercisePerformance, 'exams' | 'avgScorePercent' | 'flaggedProblematic'> & { examIds: Set<string>; percents: number[] }>();
    for (const ex of input.exercises) {
      const key = ex.exerciseGroupId || (ex.name && ex.name.trim() ? ex.name.trim() : null) || ex.id;
      let group = groups.get(key);
      if (!group) {
        group = {
          id: key,
          ...(ex.exerciseGroupId ? { groupId: ex.exerciseGroupId } : {}),
          name: ex.name || ex.title || (ex.topicTag
            ? translate('stats.analyticsPage.topicQuestion', { topic: ex.topicTag })
            : translate('stats.analyticsPage.questionFallback', { id: ex.id.substring(0, 6) })),
          topicTag: ex.topicTag,
          grade: ex.grade,
          subject: ex.subject,
          examIds: new Set(),
          percents: [],
        };
        groups.set(key, group);
      }
      const ids = examIdsOf(ex);
      ids.forEach((id) => group.examIds.add(id));
      // Prefer a member that is in an exam: that is the text the figures come from.
      if (ids.length && !group.exerciseId && input.openable.has(ex.id)) group.exerciseId = ex.id;
      group.percents.push(...percentsOf(ex));
    }
    return [...groups.values()]
      // Unlinked library items are left out.
      .filter((g) => g.examIds.size > 0)
      .map(({ examIds, percents, ...row }) => {
        const avg = percents.length ? percent(percents) : null;
        return { ...row, exams: refs(examIds), avgScorePercent: avg, flaggedProblematic: avg !== null && avg < PROBLEM_PERCENT };
      })
      .sort(byWeakest);
  }

  function variantRows(): VariantGroupComparison[] {
    const groups = new Map<string, {
      realGroup: boolean;
      name: string;
      tag?: string;
      variants: Map<string, Omit<VariantDetail, 'exams' | 'avgScorePercent'> & { examIds: Set<string>; percents: number[] }>;
    }>();
    for (const ex of input.exercises) {
      const groupId = ex.exerciseGroupId || (ex.variantKey ? (ex.name || ex.title || ex.id) : null);
      if (!groupId) continue;
      const variantKey = ex.variantKey || translate('stats.analyticsPage.defaultVariant');
      const name = ex.name || ex.title || translate('stats.analyticsPage.untitledExercise');
      let group = groups.get(groupId);
      if (!group) {
        group = { realGroup: !!ex.exerciseGroupId, name, tag: ex.topicTag, variants: new Map() };
        groups.set(groupId, group);
      }
      let variant = group.variants.get(variantKey);
      if (!variant) {
        variant = { exerciseId: ex.id, openable: input.openable.has(ex.id), variantKey, name, maxPoints: ex.maxPoints ?? 0, examIds: new Set(), percents: [] };
        group.variants.set(variantKey, variant);
      }
      examIdsOf(ex).forEach((id) => variant.examIds.add(id));
      variant.percents.push(...percentsOf(ex));
    }

    const rows: VariantGroupComparison[] = [];
    for (const [groupId, group] of groups) {
      const members = [...group.variants.values()];
      // Unlinked library items are left out.
      if (members.every((v) => v.examIds.size === 0)) continue;
      const variants: VariantDetail[] = members
        .map(({ examIds, percents, ...variant }) => ({ ...variant, exams: refs(examIds), avgScorePercent: percents.length ? percent(percents) : null }))
        .sort((a, b) => compareText(a.variantKey, b.variantKey));
      const averages = variants.map((v) => v.avgScorePercent).filter((v): v is number => v !== null);
      const delta = averages.length >= 2 ? Math.max(...averages) - Math.min(...averages) : null;
      rows.push({
        groupId,
        groupIdIsReal: group.realGroup,
        groupName: group.name,
        topicTag: group.tag,
        variants,
        maxDeltaPercent: delta,
        flaggedFairnessIssue: delta !== null && delta >= FAIRNESS_GAP_PERCENT,
      });
    }
    return rows;
  }
}
