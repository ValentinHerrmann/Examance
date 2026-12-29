// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import ExamPageHeader from '../../src/lib/components/exam/ExamPageHeader.svelte';
import { examNavContext, type ExamNavContext } from '../../src/lib/stores/shell';
import type { ExamRecord } from '../../src/lib/db/schema';

const nav = (patch: Partial<ExamNavContext> = {}): ExamNavContext => ({ examId: 'e', exam: { id: 'e', title: 'KA' } as ExamRecord, submissionCount: 0, loaded: true, progress: {}, ...patch });
const filled = () => screen.getByRole('link').className.includes('bg-primary');
const show = (props: { taskOpen?: boolean } = {}) => render(ExamPageHeader, { examId: 'e', step: 'print', title: 'Print', ...props });

beforeEach(() => examNavContext.set(nav()));
afterEach(cleanup);

describe('"Next" in the step header', () => {
  it('is outlined while the exam loads and filled when the status could not be read', () => {
    examNavContext.set(nav({ loaded: false }));
    show();
    expect(filled()).toBe(false);
    cleanup();
    examNavContext.set(nav());
    show();
    expect(filled()).toBe(true);
  });

  it('follows the sidebar status', () => {
    examNavContext.set(nav({ progress: { print: { count: 0, total: 2, done: false } } }));
    show();
    expect(filled()).toBe(false);
    cleanup();
    examNavContext.set(nav({ progress: { print: { count: 0, total: 2, done: false, ready: true } } }));
    show();
    expect(filled()).toBe(true);
  });

  it('follows the page where that knows more', () => {
    show({ taskOpen: true });
    expect(filled()).toBe(false);
  });

  it('leads from Scans to Paper grading for an exam graded on paper', () => {
    examNavContext.set(nav({ exam: { id: 'e', title: 'KA', digitalGrading: false } as ExamRecord }));
    render(ExamPageHeader, { examId: 'e', step: 'scan', title: 'Scans' });
    expect(filled()).toBe(true);
    expect(screen.getByRole('link').getAttribute('href')).toBe('/exam/e/manual');
  });
});
