// @vitest-environment jsdom
/** The score grid writes only the cells the teacher changed, so an older grid never writes over points entered elsewhere. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../../src/lib/i18n';
import type { ExerciseRecord, StudentRecord, SubmissionRecord } from '../../src/lib/db/schema';

const save = vi.hoisted(() => vi.fn());
vi.mock('#lib/grading/scoreService', () => ({ saveSubmissionScores: save, submissionForStudent: vi.fn() }));
vi.mock('#lib/utils/studentLookup', async (original) => ({ ...(await original<object>()), buildSubmissionMap: async (subs: SubmissionRecord[]) => new Map(subs.map((s) => [s.pseudonymHmac, s])) }));

const { default: ScoreGrid } = await import('../../src/lib/components/manual-grading/ScoreGrid.svelte');

const exercise = (id: string) => ({ id, name: id, title: id, maxPoints: 9, questionType: 'free_text' }) as unknown as ExerciseRecord;
const students = [{ examId: 'e', pseudonymHmac: 'p1', pseudonymVersion: 2, studentName: 'S' }] as unknown as StudentRecord[];
const submissions = [{ id: 's1', examId: 'e', pseudonymHmac: 'p1', pseudonymVersion: 2 }] as unknown as SubmissionRecord[];

async function open(orientation: 'students' | 'exercises') {
  render(ScoreGrid, { orientation, examId: 'e', exercises: [exercise('a'), exercise('b')], students, submissions, scoresMap: new Map([['s1', { a: 1, b: null }]]) });
  await waitFor(() => expect((screen.getAllByRole('textbox')[0] as HTMLInputElement).value).toBe('1'));
  return screen.getAllByRole('textbox') as HTMLInputElement[];
}
const written = () => save.mock.calls.map(([, , , values]) => Object.fromEntries(values));

beforeEach(() => {
  save.mockReset().mockImplementation(async (_exam, _sub, _ids, values: Map<string, number | null>) => values);
});
afterEach(cleanup);

describe('score grid', () => {
  it.each(['students', 'exercises'] as const)('writes nothing when a cell is left unchanged (%s)', async (orientation) => {
    for (const cell of await open(orientation)) await fireEvent.blur(cell);
    expect(save).not.toHaveBeenCalled();
  });

  // Regression: points above the maximum are not written, yet the grid said "Saved".
  it.each(['students', 'exercises'] as const)('says that points above the maximum are not saved (%s)', async (orientation) => {
    const [a] = await open(orientation);
    await fireEvent.input(a, { target: { value: '99' } });
    await fireEvent.blur(a);
    await waitFor(() => expect(screen.getAllByText(translate('common.saveInvalid')).length).toBeGreaterThan(0));
    expect(save).not.toHaveBeenCalled();
  });

  it('writes only the changed cell, also back to the first value while the save runs', async () => {
    let finish!: () => void;
    save.mockImplementationOnce((_exam, _sub, _ids, values) => new Promise((resolve) => (finish = () => resolve(values))));
    const [a] = await open('students');
    await fireEvent.input(a, { target: { value: '5' } });
    await fireEvent.blur(a);
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    await fireEvent.input(a, { target: { value: '1' } });
    await fireEvent.blur(a);
    finish();
    await waitFor(() => expect(written()).toEqual([{ a: 5 }, { a: 1 }]));
  });
});
