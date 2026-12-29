// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import ExamStepBadge from '../../src/lib/components/layout/ExamStepBadge.svelte';
import { translate } from '../../src/lib/i18n';

afterEach(cleanup);
const ready = translate('exam.sidebar.badge.ready');

describe('print badge', () => {
  it('shows a check that is named, not only coloured, while files are made and nothing is ticked', () => {
    const { container } = render(ExamStepBadge, { step: 'print', status: { count: 0, total: 3, done: false, ready: true } });
    expect(screen.getByText(ready)).toBeTruthy();
    expect(screen.getByTitle(ready).className).toContain('bg-warning');
    expect(container.querySelector('svg')).toBeTruthy();
    expect(container.textContent).not.toContain('0/3');
  });

  it('adds the count to the check once some are ticked', () => {
    const { container } = render(ExamStepBadge, { step: 'print', status: { count: 1, total: 3, done: false, ready: true } });
    expect(screen.getByText('1/3')).toBeTruthy();
    expect(container.querySelector('svg')).toBeTruthy();
  });

  it('is green without the hint when all are ticked, grey when files are missing', () => {
    render(ExamStepBadge, { step: 'print', status: { count: 3, total: 3, done: true } });
    expect(screen.getByTitle(translate('exam.sidebar.badge.print', { count: 3, total: 3 })).className).toContain('text-success-fg');
    cleanup();
    render(ExamStepBadge, { step: 'print', status: { count: 1, total: 3, done: false } });
    expect(screen.getByTitle(translate('exam.sidebar.badge.print', { count: 1, total: 3 })).className).toContain('bg-surface-inset');
    expect(screen.queryByText(ready)).toBeNull();
  });
});
