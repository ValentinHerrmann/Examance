/** The propose dialog's content for an own forked exam (issue #251): what `/proposable` offers, with the original from the resync preview, the fork's own exercises and both structures. */
import { loadExamProposable } from '#lib/api/examContributions';
import { examResyncPreview, fetchSharedExamLogo, loadExamStructure } from '#lib/api/examSharing';
import type { ExamContributeView } from '#lib/components/exercise-library/ContributeModal.svelte';
import type { ExamRecord } from '#lib/db/schema';
import { translate } from '#lib/i18n';
import { loadExamLogoPreview } from '#lib/latex/logo';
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
  // The fork's rows are named by the original's ids, so the outline compares like with like.
  const toSource = new Map(preview.exercises.filter((i) => i.ownExerciseId && i.sourceExerciseId).map((i) => [i.ownExerciseId!, i.sourceExerciseId!]));
  const mineStructure = offer.structure ? await loadExamStructure(exam.id, (id) => toSource.get(id) ?? id).catch(() => null) : null;
  const ownById = new Map(own.map((ex) => [ex.id, ex]));
  const sourceById = new Map(source.exercises.map((ex) => [ex.id, ex]));
  return {
    examId: exam.id,
    title: exam.title || translate('dashboard.examList.untitledExam'),
    fields: offer.fields,
    structure: offer.structure,
    original: source.exam,
    mine: full ?? exam,
    outline: preview.sourceStructure && mineStructure ? { current: preview.sourceStructure, proposed: mineStructure } : null,
    logos: { current: () => fetchSharedExamLogo(source.id), proposed: async () => (await loadExamLogoPreview(exam.id)).bytes },
    rows: offer.exercises.map((item) => {
      const mine = ownById.get(item.ownExerciseId);
      return {
        id: item.ownExerciseId,
        sourceId: item.sourceExerciseId,
        label: mine?.name || translate('exercises.untitled'),
        kind: item.kind,
        original: item.sourceExerciseId ? (sourceById.get(item.sourceExerciseId)?.latexBody ?? '') : '',
        mine: mine?.latexBody ?? '',
      };
    }),
    removed: offer.removed.map((r) => ({
      id: r.sourceExerciseId,
      name: r.name || sourceById.get(r.sourceExerciseId)?.name || translate('exercises.untitled'),
      latex: sourceById.get(r.sourceExerciseId)?.latexBody ?? '',
    })),
  };
}
