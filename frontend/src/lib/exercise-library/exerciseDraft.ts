/** An exercise draft's answer key and validity, pure so the exercise editor and the agent connector (issue #378) save MC questions the same way. */
import { parseMcOptions, MC_MIN_OPTIONS, type McOption } from '#lib/latex/mcOptions';
import { setCompetencies, setRequirementLevel } from '#lib/latex/exerciseStructure';
import { isMcQuestion } from '#lib/grading/mcScore';
import type { TranslationKey } from '#lib/i18n';

/** The point deduction per wrong cross a new MC question starts with. */
export const MC_DEFAULT_PENALTY = 0.5;

export interface ExerciseDraft {
  name: string;
  topicTag: string;
  grade: string;
  subject: string;
  variantKey: string;
  latexBody: string;
  questionType: 'free_text' | 'mc';
  penalty: number;
  /** The title prints as LaTeX (#470); absent keeps the stored choice. */
  latexTitle?: boolean;
}

/** MC LaTeX without the AFB/competency tags, which travel separately. */
export function withoutMetaTags(latex: string): string {
  return setCompetencies(setRequirementLevel(latex, null), []);
}

/** The options as printed: the LaTeX is what gets saved, so the answer key is read from it. */
function mcOptionsOf(latex: string): McOption[] {
  return parseMcOptions(withoutMetaTags(latex)).options;
}

/** The deduction an MC draft of *source* starts with: its own (0 = no negative marking), or the default when it was no MC question. */
export function draftPenalty(source: { questionType?: string; penalty?: number } | null | undefined): number {
  return source && isMcQuestion(source) ? (source.penalty ?? MC_DEFAULT_PENALTY) : MC_DEFAULT_PENALTY;
}

/** The deduction an MC draft stores: the number input can give null, NaN or a negative value; MC scoring counts only the magnitude. */
export function draftPenaltyToStore(penalty: number): number {
  return Number.isFinite(penalty) ? Math.abs(penalty) : 0;
}

/** The `{ options, correct }` object the backend stores, or null for a free-text exercise. */
export function mcAnswerKey(draft: Pick<ExerciseDraft, 'questionType' | 'latexBody'>): { options: string[]; correct: number[] } | null {
  if (draft.questionType !== 'mc') return null;
  const opts = mcOptionsOf(draft.latexBody);
  return { options: opts.map((o) => o.text), correct: opts.flatMap((o, i) => (o.correct ? [i] : [])) };
}

/** Why an MC body cannot be saved (too few options, none correct), or null. */
export function mcBodyError(latex: string): 'exercises.editor.mcMinOptions' | 'exercises.editor.mcCorrectRequired' | null {
  const opts = mcOptionsOf(latex);
  if (opts.length < MC_MIN_OPTIONS) return 'exercises.editor.mcMinOptions';
  if (!opts.some((o) => o.correct)) return 'exercises.editor.mcCorrectRequired';
  return null;
}

/** The i18n key of why *draft* cannot be saved, or null. */
export function exerciseDraftError(draft: ExerciseDraft): TranslationKey | null {
  if (!draft.name.trim()) return 'exercises.editor.nameRequired';
  return draft.questionType === 'mc' ? mcBodyError(draft.latexBody) : null;
}
