// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { ApiError } from '../../src/lib/api/client';
import type { ContributionSummary } from '../../src/lib/api/exerciseContributions';

const acceptContribution = vi.fn(async () => {});
const loadContribution = vi.fn(async (id: string) => ({ id, version: 1 }));
vi.mock('../../src/lib/api/exerciseContributions', () => ({
  acceptContribution: (...a: unknown[]) => acceptContribution(...(a as [])),
  loadContribution: (id: string) => loadContribution(id),
  rejectContribution: vi.fn(),
  submitContributions: vi.fn(),
  withdrawContribution: vi.fn(),
}));
vi.mock('../../src/lib/api/exerciseSharing', () => ({ loadResyncPreview: vi.fn() }));
vi.mock('../../src/lib/api/examSharing', async (orig) => ({ ...(await orig<object>()), loadExamStructure: vi.fn(async () => null) }));
const acceptExamContribution = vi.fn(async () => ({}));
vi.mock('../../src/lib/api/examContributions', () => ({
  acceptExamContribution: (...a: unknown[]) => acceptExamContribution(...(a as [])),
  acceptMergePreview: vi.fn(),
  loadExamContribution: vi.fn(async (id: string) => ({ id, parts: [] })),
  rejectExamContribution: vi.fn(),
  submitExamContribution: vi.fn(),
  withdrawExamContribution: vi.fn(),
}));
const loadResultsInUse = vi.fn();
vi.mock('../../src/lib/exam/resultsInUse', () => ({ loadResultsInUse: (...a: unknown[]) => loadResultsInUse(...a) }));
vi.mock('../../src/lib/exam/examProposals', () => ({ loadExamContributeView: vi.fn() }));
vi.mock('../../src/lib/repositories/examRepository', () => ({ examRepository: { getById: vi.fn(async (id: string) => ({ id })) } }));
vi.mock('../../src/lib/services/examSync', () => ({ scheduleExamMirror: vi.fn() }));
vi.mock('../../src/lib/components/exam/ReviewExamProposalModal.svelte', async () => import('./stubs/PropsList.svelte'));
vi.mock('../../src/lib/components/exercise-library/ContributeModal.svelte', async () => import('./stubs/PropsList.svelte'));
vi.mock('../../src/lib/components/exercise-library/ReviewContributionModal.svelte', async () => import('./stubs/PropsList.svelte'));

const { default: ContributionFlow } = await import('../../src/lib/components/exercise-library/ContributionFlow.svelte');

const probes = () => (globalThis as { __propsList?: Record<string, unknown>[] }).__propsList ?? [];
const review = () => probes().find((p) => 'onAccept' in p)!;
const settle = async () => {
  for (let i = 0; i < 5; i++) await tick();
};
const callbacks = () => ({ onNotice: vi.fn(), onError: vi.fn(), onAccepted: vi.fn(), onDecided: vi.fn(), onSubmitted: vi.fn() });

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  (globalThis as { __propsList?: unknown[] }).__propsList = [];
});

describe('ContributionFlow', () => {
  it('accepts a proposal, closes the review and reloads proposals and library', async () => {
    const cb = callbacks();
    const { component } = render(ContributionFlow, cb);
    (component as unknown as { review: (c: ContributionSummary) => void }).review({ id: 'c1' } as ContributionSummary);
    await settle();
    expect(review().open).toBe(true);
    await (review().onAccept as (id: string, o: object) => Promise<void>)('c1', { asVariant: false });
    await settle();
    expect(cb.onAccepted).toHaveBeenCalledTimes(1);
    expect(cb.onNotice).toHaveBeenCalledTimes(1);
    expect(review().open).toBe(false);
  });

  it('keeps the review open with the reloaded proposal after a conflict', async () => {
    acceptContribution.mockRejectedValueOnce(new ApiError(409, 'ERR_CONFLICT', 'changed'));
    const cb = callbacks();
    const { component } = render(ContributionFlow, cb);
    (component as unknown as { review: (c: ContributionSummary) => void }).review({ id: 'c1' } as ContributionSummary);
    await settle();
    await (review().onAccept as (id: string, o: object) => Promise<void>)('c1', { asVariant: false });
    await settle();
    expect(cb.onAccepted).not.toHaveBeenCalled();
    expect(review().open).toBe(true);
    expect(review().keepEdits).toBe(true);
  });

  it('applies an exam proposal in place keeping the graded exercises and scanned versions read in the browser', async () => {
    loadResultsInUse.mockResolvedValueOnce({ gradedExerciseIds: new Set(['x1']), versionsWithSubmissions: new Set(['v1']) });
    const cb = callbacks();
    const { component } = render(ContributionFlow, { ...cb, kind: 'exam' });
    (component as unknown as { review: (c: object) => void }).review({ id: 'c1', ownExamId: 'e1' });
    await settle();
    await (review().onAccept as (id: string, o: object) => Promise<void>)('c1', { mode: 'in_place', header: true, partIds: [], merges: {} });
    await settle();
    expect(acceptExamContribution).toHaveBeenCalledWith('c1', expect.objectContaining({ keepExerciseIds: ['x1'], keepVersionIds: ['v1'] }));
    expect(cb.onAccepted).toHaveBeenCalledTimes(1);
  });

  it('never applies an exam proposal in place when the results cannot be read', async () => {
    loadResultsInUse.mockResolvedValueOnce(null);
    const cb = callbacks();
    const { component } = render(ContributionFlow, { ...cb, kind: 'exam' });
    (component as unknown as { review: (c: object) => void }).review({ id: 'c1', ownExamId: 'e1' });
    await settle();
    await (review().onAccept as (id: string, o: object) => Promise<void>)('c1', { mode: 'in_place', header: true, partIds: [], merges: {} });
    await settle();
    expect(acceptExamContribution).not.toHaveBeenCalled();
    expect(review().open).toBe(true);
    expect(review().error).toBeTruthy();
  });
});
