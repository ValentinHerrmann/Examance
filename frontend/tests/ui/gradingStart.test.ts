// @vitest-environment jsdom
/** Only the first exercise with open work gets the filled button (one main action per step page). */
import { cleanup, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExamRecord } from '../../src/lib/db/schema';

const data = vi.hoisted(() => ({ submissions: [{ id: 's1' }] as unknown[], progress: [] as unknown[] }));
vi.mock('$app/navigation', () => ({ goto: vi.fn() }));
vi.mock('#lib/stores/session', async (original) => ({ ...(await original<object>()), awaitSessionReady: async () => {}, isUnlocked: { subscribe: (run: (v: boolean) => void) => (run(true), () => {}) } }));
vi.mock('#lib/grading/exercisePassLoad', () => ({ loadPassData: async () => ({ exercises: [], submissions: data.submissions, studentsOf: new Map(), wholeOpen: new Set() }) }));
vi.mock('#lib/grading/exercisePass', () => ({ passProgress: () => data.progress }));

const { default: GradingStart } = await import('../../src/lib/components/grading/GradingStart.svelte');
const { examNavContext } = await import('../../src/lib/stores/shell');
const { translate } = await import('../../src/lib/i18n');

const row = (exerciseId: string, open: number) => ({ exerciseId, total: 5, open, aiOpen: 0 });
const filledLinks = () => screen.getAllByRole('link').filter((a) => a.className.includes('bg-primary')).map((a) => a.textContent?.trim());

beforeEach(() => examNavContext.set({ examId: 'e', exam: { id: 'e', title: 'KA' } as ExamRecord, submissionCount: 1, loaded: true, progress: {} }));
afterEach(cleanup);

describe('grading start page', () => {
  it('fills the first exercise with open work only', async () => {
    data.submissions = [{ id: 's1' }];
    data.progress = [row('a', 0), row('b', 2), row('c', 3)];
    render(GradingStart, { examId: 'e' });
    const next = await screen.findAllByRole('link', { name: translate('grading.start.nextUngraded') });
    expect(next.map((a) => a.className.includes('bg-primary'))).toEqual([true, false]);
    expect(filledLinks()).toHaveLength(1);
  });

  it('fills "Next" when everything is graded', async () => {
    data.progress = [row('a', 0)];
    render(GradingStart, { examId: 'e' });
    await screen.findByRole('link', { name: translate('grading.start.fromBeginning') });
    expect(filledLinks()).toEqual([translate('exam.flow.next', { step: translate('exam.sidebar.results') })]);
  });

  it('leads to the scans while there are none', async () => {
    data.submissions = [];
    render(GradingStart, { examId: 'e' });
    await screen.findByRole('link', { name: translate('grading.start.toScans') });
    expect(filledLinks()).toEqual([translate('grading.start.toScans')]);
  });
});
