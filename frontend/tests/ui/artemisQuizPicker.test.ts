// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte';
import type { ArtemisQuiz, ArtemisScore } from '../../src/lib/api/integrations';
import { translate } from '../../src/lib/i18n';

const quizzes: ArtemisQuiz[] = [
  { id: 7, title: 'Quiz 1', max_points: 4, release_date: null, start_date: '2026-10-15T08:00:00Z', due_date: null },
  { id: 9, title: 'Quiz 2', max_points: 4, release_date: null, start_date: '2026-10-22T08:00:00Z', due_date: null },
];
const scores: ArtemisScore[] = [{ login: 'ab12cde', name: 'Muster, Max', score: 75 }];

vi.mock('../../src/lib/api/integrations', async (original) => ({
  ...(await original<typeof import('../../src/lib/api/integrations')>()),
  fetchArtemisQuizzes: vi.fn(async () => quizzes.map((q) => ({ ...q }))),
  fetchArtemisScores: vi.fn(async () => scores),
}));

const { default: ArtemisQuizPicker } = await import('../../src/lib/components/collected/ArtemisQuizPicker.svelte');

afterEach(cleanup);

describe('ArtemisQuizPicker', () => {
  it('lists the loaded quizzes without crashing and hands over the picked one with its scores (regression: unset boxes threw)', async () => {
    const onLoaded = vi.fn();
    const { getByLabelText, getByRole, findAllByRole } = render(ArtemisQuizPicker, { onLoaded });
    await fireEvent.input(getByLabelText(translate('lms.artemis.courseId')), { target: { value: '42' } });
    await fireEvent.input(getByLabelText(translate('lms.artemis.token')), { target: { value: 'token' } });
    await fireEvent.click(getByRole('button', { name: translate('collected.importScores.loadQuizzes') }));

    const boxes = await findAllByRole('checkbox');
    expect(boxes).toHaveLength(2);
    expect(boxes.every((b) => !(b as HTMLInputElement).checked)).toBe(true);

    await fireEvent.click(boxes[1]);
    await fireEvent.click(getByRole('button', { name: translate('collected.importScores.loadScores', { count: 1 }) }));
    await waitFor(() => expect(onLoaded).toHaveBeenCalledOnce());
    const [course, picked, loaded] = onLoaded.mock.calls[0];
    expect(course).toMatchObject({ courseId: 42, jwt: 'token' });
    expect(picked.map((q: ArtemisQuiz) => q.id)).toEqual([9]);
    expect(loaded).toEqual([scores]);
  });
});
