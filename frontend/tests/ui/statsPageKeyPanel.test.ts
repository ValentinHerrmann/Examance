// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import { createRawSnippet } from 'svelte';

import { summarizeExam, type ExamResult } from '../../src/lib/analytics/stats';
import StatsPage from '../../src/lib/components/stats/StatsPage.svelte';

beforeEach(() => vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} }));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const result = { submissionId: 's1', percentage: 60, gradedPoints: 6, gradedMaxPoints: 10, isComplete: true } as unknown as ExamResult;
const noop = () => {};

describe('StatsPage', () => {
  it('keeps the grading key panel, with its unsaved edits, when the shown statistics become empty', async () => {
    const props = {
      exam: null, totalMaxPoints: 10, submissionCount: 1, submissionIds: ['s1'], showConfirmModal: false,
      onOpenExport: noop, onConfirmExport: noop, onCancelExport: noop,
      gradingKeyPanel: createRawSnippet(() => ({ render: () => '<input aria-label="cutoff" />' })),
    };
    const { rerender } = render(StatsPage, { ...props, stats: summarizeExam([result]) });
    const field = screen.getByLabelText('cutoff');
    await rerender({ stats: summarizeExam([]) });
    expect(screen.getByLabelText('cutoff')).toBe(field);
    await rerender({ stats: null, loadError: 'failed' });
    expect(screen.getByLabelText('cutoff')).toBe(field);
  });
});
