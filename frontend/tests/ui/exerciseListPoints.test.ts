// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import ExerciseList from '../../src/lib/components/exam/ExerciseList.svelte';
import { translate } from '../../src/lib/i18n';
import type { ExerciseRecord } from '../../src/lib/db/schema';

afterEach(() => cleanup());

const ex = (id: string, latexBody: string, maxPoints: number) =>
  ({ id, name: id, latexBody, maxPoints, questionType: 'free_text' }) as unknown as ExerciseRecord;

describe('ExerciseList points (issue #466)', () => {
  // Regression: MC group members counted their LaTeX's points while the Overview summed the stored maxima, so the two tabs showed different totals.
  it('sums the stored maxima, as the Overview and grading do', () => {
    const exercises = [ex('free', String.raw`\BE`, 4), ex('mc1', String.raw`\Lmulti`, 2), ex('mc2', String.raw`\Lmulti`, 3)];
    const mcGroups = [{ id: 'g1', title: 'MC', scoringText: '', memberIds: ['mc1', 'mc2'] }];
    render(ExerciseList, { exercises, mcGroups, onRemove: () => {} });
    expect(screen.getByText(translate('exam.exerciseList.summary', { count: 4, points: 9 }))).toBeTruthy();
    expect(screen.getByText(`5 ${translate('exam.exerciseList.points')}`)).toBeTruthy();
  });
});
