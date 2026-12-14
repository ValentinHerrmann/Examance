/** Pure MC/SC/TF scoring shared by omrWorker.ts and the review UI so they never disagree. Takes only one exercise's own fields: ExamMcGroup is layout-only and must never enter scoring (see the Grading & Statistics Invariant in CLAUDE.md). */

import type { OmrScoreMeta } from '#lib/db/schema';

export type McQuestionType = 'mc' | 'sc' | 'tf';

/** True if `ex` is an MC/SC/TF exercise. Prefer over `questionType !== 'free_text'`: legacy records have `questionType === undefined`, which passes that check and is mis-routed into the MC path. */
export function isMcQuestion(ex: { questionType?: string }): boolean {
  return ex.questionType === 'mc' || ex.questionType === 'sc' || ex.questionType === 'tf';
}

/** Points one wrongly ticked box costs, as `computeMcScore` applies it (and the overlay stamps it): `mc` takes `|penalty|`; `sc`/`tf` only a negative `penalty`. A missing or non-numeric penalty costs nothing. */
export function wrongTickDeduction(questionType: McQuestionType, penalty: number): number {
  if (!Number.isFinite(penalty)) return 0;
  if (questionType === 'mc') return Math.abs(penalty);
  return penalty < 0 ? -penalty : 0;
}

/** Score for one MC/SC/TF exercise. `mc`: `clamp(#correctSelected - |penalty| * #wrongSelected, 0, maxPoints)`. `sc`/`tf`: exact match scores `maxPoints`, else `0` or the signed `penalty` if negative (legacy negative marking for a wrong single choice). */
export function computeMcScore(
  questionType: McQuestionType,
  selectedOptions: number[],
  correctAnswers: number[],
  penalty: number,
  maxPoints: number
): number {
  const correctSet = new Set(correctAnswers);
  const selectedSet = new Set(selectedOptions);

  if (questionType === 'mc') {
    let numCorrect = 0;
    let numWrong = 0;
    for (const opt of selectedSet) {
      if (correctSet.has(opt)) numCorrect++;
      else numWrong++;
    }
    const raw = numCorrect - wrongTickDeduction('mc', penalty) * numWrong;
    return Math.max(0, Math.min(maxPoints, raw));
  }

  // sc / tf: exact match required.
  const isExactMatch =
    selectedOptions.length === correctAnswers.length &&
    [...selectedSet].every((opt) => correctSet.has(opt));

  if (isExactMatch) return maxPoints;
  const deduction = wrongTickDeduction(questionType, penalty);
  if (selectedOptions.length > 0 && deduction > 0) return -deduction;
  return 0;
}

export type { OmrScoreMeta };

export interface McCorrectionResult {
  nextSelectedOptions: number[];
  nextScore: number;
  nextOmrMeta: OmrScoreMeta;
}

/**
 * Returns the preserved or newly-initialized original detection snapshot.
 */
function resolveOriginalSnapshot(
  omrMeta?: OmrScoreMeta,
  currentSelectedOptions: number[] = [],
  currentScore?: number
): OmrScoreMeta['original'] | undefined {
  if (omrMeta?.original) {
    return {
      confidence: omrMeta.original.confidence,
      selectedOptions: [...omrMeta.original.selectedOptions],
      score: omrMeta.original.score,
      flaggedOptions: omrMeta.original.flaggedOptions ? [...omrMeta.original.flaggedOptions] : undefined,
    };
  }
  if (omrMeta) {
    return {
      confidence: omrMeta.confidence,
      selectedOptions: [...currentSelectedOptions],
      score: currentScore,
      flaggedOptions: omrMeta.flaggedOptions ? [...omrMeta.flaggedOptions] : undefined,
    };
  }
  return undefined;
}

/** Sets explicit selected options for an MC/SC/TF exercise (e.g. from checkboxes), recomputes score, preserves original detection snapshot, and marks as manually reviewed. */
export function setMcSelectedOptions(
  questionType: McQuestionType,
  selectedOptions: number[],
  correctAnswers: number[],
  penalty: number,
  maxPoints: number,
  omrMeta?: OmrScoreMeta,
  currentScore?: number
): McCorrectionResult {
  const normalizedOptions = [...selectedOptions].sort((a, b) => a - b);
  const nextScore = computeMcScore(
    questionType,
    normalizedOptions,
    correctAnswers,
    penalty,
    maxPoints
  );

  const original = resolveOriginalSnapshot(omrMeta, selectedOptions, currentScore);

  const correctedDetections = omrMeta?.detections
    ? {
        ...omrMeta.detections,
        bubbles: omrMeta.detections.bubbles.map((b) => ({
          ...b,
          state: (normalizedOptions.includes(b.optionIndex) ? 'marked' : 'blank') as 'marked' | 'blank',
        })),
      }
    : undefined;

  // Spread first: run snapshot, raw readings, alignmentUncertain and any future field must survive a review — never enumerate the fields to keep.
  const nextOmrMeta: OmrScoreMeta = {
    ...omrMeta,
    confidence: 'high',
    source: 'manual',
    flaggedOptions: omrMeta?.flaggedOptions,
    original,
    reviewedAt: new Date().toISOString(),
    detections: correctedDetections,
  };

  return {
    nextSelectedOptions: normalizedOptions,
    nextScore,
    nextOmrMeta,
  };
}

/** Toggles an option index for an MC/SC/TF exercise and returns the updated selectedOptions, score, and omrMeta (marking source as manual, recording reviewedAt, and preserving original detection). */
export function applyMcCorrection(
  questionType: McQuestionType,
  selectedOptions: number[],
  toggledOptionIdx: number,
  correctAnswers: number[],
  penalty: number,
  maxPoints: number,
  { omrMeta, storedScore }: {
    omrMeta?: OmrScoreMeta;
    /** The stored score, for the first `original` snapshot; a hand-typed score must survive in it. */
    storedScore?: number;
  } = {}
): McCorrectionResult {
  const isSingleAnswer = questionType === 'sc' || questionType === 'tf';
  const alreadySelected = selectedOptions.includes(toggledOptionIdx);

  let nextSelectedOptions: number[];
  if (isSingleAnswer) {
    nextSelectedOptions = alreadySelected ? [] : [toggledOptionIdx];
  } else if (alreadySelected) {
    nextSelectedOptions = selectedOptions.filter((o) => o !== toggledOptionIdx);
  } else {
    nextSelectedOptions = [...selectedOptions, toggledOptionIdx].sort((a, b) => a - b);
  }

  const currentScore =
    storedScore ?? computeMcScore(questionType, selectedOptions, correctAnswers, penalty, maxPoints);
  const original = resolveOriginalSnapshot(omrMeta, selectedOptions, currentScore);

  const correctedDetections = omrMeta?.detections
    ? {
        ...omrMeta.detections,
        bubbles: omrMeta.detections.bubbles.map((b) => ({
          ...b,
          state: (nextSelectedOptions.includes(b.optionIndex) ? 'marked' : 'blank') as 'marked' | 'blank',
        })),
      }
    : undefined;

  // Spread first: run snapshot, raw readings, alignmentUncertain and any future field must survive a review — never enumerate the fields to keep.
  const nextOmrMeta: OmrScoreMeta = {
    ...omrMeta,
    confidence: 'high',
    source: 'manual',
    flaggedOptions: omrMeta?.flaggedOptions,
    original,
    reviewedAt: new Date().toISOString(),
    detections: correctedDetections,
  };

  const nextScore = computeMcScore(
    questionType,
    nextSelectedOptions,
    correctAnswers,
    penalty,
    maxPoints
  );

  return {
    nextSelectedOptions,
    nextScore,
    nextOmrMeta,
  };
}

/**
 * Restores the originally detected options, confidence, and score.
 */
export function restoreOriginalDetection(
  questionType: McQuestionType,
  correctAnswers: number[],
  penalty: number,
  maxPoints: number,
  omrMeta?: OmrScoreMeta
): McCorrectionResult | null {
  if (!omrMeta?.original) {
    return null;
  }

  const restoredOptions = [...omrMeta.original.selectedOptions].sort((a, b) => a - b);
  const restoredScore =
    omrMeta.original.score ?? computeMcScore(questionType, restoredOptions, correctAnswers, penalty, maxPoints);

  // Back to what the scanner saw — including 'ambiguous', so the unsure frames return.
  const restoredDetections = omrMeta.detections
    ? {
        ...omrMeta.detections,
        bubbles: omrMeta.detections.bubbles.map((b) => ({
          ...b,
          state:
            b.detectedState ??
            ((restoredOptions.includes(b.optionIndex) ? 'marked' : 'blank') as 'marked' | 'blank'),
        })),
      }
    : undefined;

  const nextOmrMeta: OmrScoreMeta = {
    ...omrMeta,
    // Back to an unreviewed detection.
    reviewedAt: undefined,
    confidence: omrMeta.original.confidence,
    source: 'omr',
    flaggedOptions: omrMeta.original.flaggedOptions ? [...omrMeta.original.flaggedOptions] : undefined,
    original: {
      confidence: omrMeta.original.confidence,
      selectedOptions: [...omrMeta.original.selectedOptions],
      score: omrMeta.original.score,
      flaggedOptions: omrMeta.original.flaggedOptions ? [...omrMeta.original.flaggedOptions] : undefined,
    },
    detections: restoredDetections,
  };

  return {
    nextSelectedOptions: restoredOptions,
    nextScore: restoredScore,
    nextOmrMeta,
  };
}

/** Replaces a stored score (hand-typed, or from an older answer key) with the answer key's score for the unchanged selection. Snapshots the stored values as `original`; the review state is untouched. */
export function applyAnswerKeyScore(
  questionType: McQuestionType,
  selectedOptions: number[],
  correctAnswers: number[],
  penalty: number,
  maxPoints: number,
  storedScore: number,
  omrMeta: OmrScoreMeta
): McCorrectionResult {
  return {
    nextSelectedOptions: [...selectedOptions],
    nextScore: computeMcScore(questionType, selectedOptions, correctAnswers, penalty, maxPoints),
    nextOmrMeta: { ...omrMeta, original: resolveOriginalSnapshot(omrMeta, selectedOptions, storedScore) },
  };
}

/**
 * Confirms the current detection as verified by the user without changing option selections.
 */
export function confirmDetection(
  selectedOptions: number[],
  score: number,
  omrMeta?: OmrScoreMeta
): McCorrectionResult {
  const original = resolveOriginalSnapshot(omrMeta, selectedOptions, score);

  // Display states follow the confirmed selection, like after a correction.
  const confirmedDetections = omrMeta?.detections
    ? {
        ...omrMeta.detections,
        bubbles: omrMeta.detections.bubbles.map((b) => ({
          ...b,
          state: (selectedOptions.includes(b.optionIndex) ? 'marked' : 'blank') as 'marked' | 'blank',
        })),
      }
    : undefined;

  const nextOmrMeta: OmrScoreMeta = {
    ...omrMeta,
    confidence: omrMeta?.confidence ?? 'high',
    source: 'manual',
    flaggedOptions: omrMeta?.flaggedOptions,
    original,
    reviewedAt: new Date().toISOString(),
    detections: confirmedDetections,
  };

  return {
    nextSelectedOptions: [...selectedOptions],
    nextScore: score,
    nextOmrMeta,
  };
}
