import { afterEach, describe, expect, it } from 'vitest';
import type { ExerciseRecord } from '../src/lib/db/schema';
import { gradingStore } from '../src/lib/grading/gradingStore';
import { resetExercise, scoresLoaded, setPart, setTotal } from '../src/lib/grading/scoreEdits';

const ex = { id: 'ex-1', maxPoints: 4, latexBody: '' } as unknown as ExerciseRecord;

afterEach(() => gradingStore.reset());

describe('score edits while the scores load (#461)', () => {
  it('refuses typed scores until the stored scores are in the store', () => {
    expect(scoresLoaded()).toBe(false);
    setTotal(ex, 3);
    setPart(ex, 'a', 1);
    expect(gradingStore.getState().scoreInputs).toEqual({});
    expect(gradingStore.getState().partInputs).toEqual({});
    expect(gradingStore.getState().isDirty).toBe(false);
  });

  it('keeps the loaded scores when a reset is clicked during the load', () => {
    gradingStore.setScoreInputs({ 'ex-1': 2 });
    resetExercise(ex);
    expect(gradingStore.getState().scoreInputs).toEqual({ 'ex-1': 2 });
  });

  it('takes typed scores once the scores are loaded', () => {
    gradingStore.setScoresSubmissionId('sub-1');
    setTotal(ex, 3);
    expect(gradingStore.getState().scoreInputs).toEqual({ 'ex-1': 3 });
    expect(gradingStore.getState().isDirty).toBe(true);
  });
});
