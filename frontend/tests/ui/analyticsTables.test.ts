// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import ExerciseQualityTable from '../../src/lib/components/analytics/ExerciseQualityTable.svelte';
import { translate } from '../../src/lib/i18n';
import { fmt } from '../../src/lib/utils/format';
import { get } from 'svelte/store';

afterEach(cleanup);

const row = { id: 'Pendel', name: 'Pendel', exerciseId: 'x1', avgScorePercent: 80, flaggedProblematic: false, exams: [{ id: 'e1', title: 'Mechanik', deleted: false }, { id: 'e2', title: 'Alt', deleted: true }] };

it('links the exams, opens an exercise without a group and says when nothing is flagged', async () => {
  const onOpenExercise = vi.fn();
  const view = render(ExerciseQualityTable, { exerciseStats: [row], displayedExerciseStats: [row], examsCount: 2, showAll: false, onOpenExercise });
  expect(view.getByRole('link', { name: 'Mechanik' }).getAttribute('href')).toBe('/exam/e1');
  expect(view.queryByRole('link', { name: /Alt/ })).toBeNull();
  await fireEvent.click(view.getByRole('button', { name: 'Pendel' }));
  expect(onOpenExercise).toHaveBeenCalledWith('x1');
  expect(view.getByText(translate('stats.exerciseQuality.noneFlagged', { percent: get(fmt).percent(0.6, 0) }))).toBeTruthy();
});
