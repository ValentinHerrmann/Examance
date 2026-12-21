// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { translate } from '../../src/lib/i18n';
import type { LayoutReportPage, LayoutReportSummary } from '../../src/lib/api/layoutReports';

const listLayoutReports = vi.fn();
vi.mock('../../src/lib/api/layoutReports', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listLayoutReports: (status: string) => listLayoutReports(status),
}));

const { default: LayoutReports } = await import('../../src/lib/components/admin/LayoutReports.svelte');

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const settle = async () => {
  for (let i = 0; i < 5; i++) await tick();
};

function page(status: 'open' | 'done', title: string): LayoutReportPage {
  const item: LayoutReportSummary = {
    id: title,
    reporter_email: 'a@example.org',
    source_kind: 'exam',
    source_title: title,
    status,
    allow_publication: false,
    problem: `${title} problem`,
    created_at: '2026-12-01T10:00:00Z',
    resolved_at: null,
  };
  return { items: [item], total: 1, open_count: 1 };
}

// #472: switching the filter quickly must not let the slower earlier answer overwrite the list.
describe('LayoutReports', () => {
  it('drops the answer for a filter that was switched away from', async () => {
    let answerOpen: (value: LayoutReportPage) => void = () => {};
    listLayoutReports.mockReturnValueOnce(new Promise((resolve) => (answerOpen = resolve)));
    listLayoutReports.mockResolvedValueOnce(page('done', 'Done report'));
    render(LayoutReports);
    await fireEvent.click(screen.getByRole('button', { name: translate('layoutReport.admin.filterDone') }));
    await settle();
    expect(screen.getByText(/Done report/)).toBeTruthy();

    answerOpen(page('open', 'Open report'));
    await settle();
    expect(screen.queryByText(/Open report/)).toBeNull();
    expect(screen.getByText(/Done report/)).toBeTruthy();
  });
});
