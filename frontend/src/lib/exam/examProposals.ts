/** The propose dialog's content for an own forked exam (issue #251): what `/proposable` offers, with the original's LaTeX from the resync preview and the fork's own exercises. */
import { loadExamProposable } from '#lib/api/examContributions';
import { examResyncPreview } from '#lib/api/examSharing';
import type { ExamContributeView } from '#lib/components/exercise-library/ContributeModal.svelte';
import type { ExamRecord } from '#lib/db/schema';
import { examHeaderChanges } from '#lib/exam/examHeaderDiff';
import { translate } from '#lib/i18n';
import { examRepository } from '#lib/repositories/examRepository';
import { exerciseRepository } from '#lib/repositories/exerciseRepository';

/** Null once the original is no longer shared. */
export async function loadExamContributeView(exam: ExamRecord, key: CryptoKey | null): Promise<ExamContributeView | null> {
  const [offer, preview, own, full] = await Promise.all([
    loadExamProposable(exam.id),
    examResyncPreview(exam.id),
    exerciseRepository.getByExamId(exam.id, key),
    // The list passes a summary; the full record carries every header field.
    examRepository.getById(exam.id, key).catch(() => undefined),
  ]);
  const source = preview.source;
  if (!offer.sourceAvailable || !source) return null;
  const ownById = new Map(own.map((ex) => [ex.id, ex]));
  const sourceById = new Map(source.exercises.map((ex) => [ex.id, ex]));
  return {
    title: exam.title || translate('dashboard.examList.untitledExam'),
    header: offer.header,
    headerChanges: offer.header ? examHeaderChanges(source.exam, full ?? exam) : [],
    rows: offer.exercises.map((item) => {
      const mine = ownById.get(item.ownExerciseId);
      return {
        id: item.ownExerciseId,
        label: mine?.name || translate('exercises.untitled'),
        kind: item.kind,
        original: item.sourceExerciseId ? (sourceById.get(item.sourceExerciseId)?.latexBody ?? '') : '',
        mine: mine?.latexBody ?? '',
      };
    }),
  };
}
