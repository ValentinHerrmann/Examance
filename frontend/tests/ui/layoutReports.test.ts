// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { translate } from '../../src/lib/i18n';
import type { LayoutReportPage, LayoutReportSummary } from '../../src/lib/api/layoutReports';

const listLayoutReports = vi.fn();
const getLayoutReport = vi.fn();
vi.mock('../../src/lib/api/layoutReports', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listLayoutReports: (status: string) => listLayoutReports(status),
  getLayoutReport: (id: string) => getLayoutReport(id),
  getLayoutReportFile: async () => new TextEncoder().encode('data').buffer,
}));
const downloadUrl = vi.fn();
vi.mock('../../src/lib/utils/download', async (importOriginal) => ({ ...(await importOriginal<object>()), downloadUrl: (url: string, name: string) => downloadUrl(url, name) }));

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

  it('opens known file types in a tab and only downloads every other one', async () => {
    const blobTypes: string[] = [];
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: (blob: Blob) => `blob:${blobTypes.push(blob.type)}`, revokeObjectURL: () => {} }));
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    listLayoutReports.mockResolvedValue(page('open', 'Report'));
    const file = (filename: string, mime_type: string) => ({ id: filename, filename, mime_type, byte_size: 4 });
    getLayoutReport.mockResolvedValue({ ...page('open', 'Report').items[0], engine: 'browser', app_version: '', expected: '', compile_error: null, resolution_note: null, files: [file('exam.tex', 'text/x-tex'), file('page.html', 'text/html')] });
    render(LayoutReports);
    await screen.findByText('Report problem');
    // The status filter has the same label, the report's button comes last.
    await fireEvent.click(screen.getAllByRole('button', { name: translate('layoutReport.admin.open') }).at(-1)!);

    // The LaTeX file has "Open" and "Download", the other one "Download" only.
    const downloads = await screen.findAllByRole('button', { name: translate('layoutReport.admin.downloadFile') });
    expect(downloads).toHaveLength(2);
    await fireEvent.click(screen.getByRole('button', { name: translate('layoutReport.admin.openFile') }));
    await vi.waitFor(() => expect(open).toHaveBeenCalledTimes(1));
    await fireEvent.click(downloads[1]);
    await vi.waitFor(() => expect(downloadUrl).toHaveBeenCalledWith(expect.any(String), 'page.html'));
    expect(blobTypes).toEqual(['text/plain;charset=utf-8', 'application/octet-stream']);
    expect(open).toHaveBeenCalledTimes(1);
  });
});
