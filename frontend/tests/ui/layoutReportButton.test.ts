// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { translate } from '../../src/lib/i18n';

vi.mock('../../src/lib/legal/retentionPeriods', () => ({ fetchRetentionPeriods: async () => null }));

const submitLayoutReport = vi.fn(async () => {});
vi.mock('../../src/lib/api/layoutReports', () => ({ submitLayoutReport: (...args: unknown[]) => submitLayoutReport(...(args as [])) }));

const { default: LayoutReportButton } = await import('../../src/lib/components/layout-report/LayoutReportButton.svelte');

afterEach(cleanup);

const publication = () => screen.findByRole<HTMLInputElement>('checkbox', { name: translate('layoutReport.dialog.publication') });

describe('LayoutReportButton', () => {
  it('starts every report with publication off', async () => {
    render(LayoutReportButton, { kind: 'exam', title: 'Exam', collectFiles: async () => [] });
    const openButton = screen.getByRole('button', { name: translate('layoutReport.button') });
    await fireEvent.click(openButton);
    expect((await publication()).checked).toBe(false);
    await fireEvent.click(await publication());
    expect((await publication()).checked).toBe(true);

    await fireEvent.click(screen.getByRole('button', { name: translate('common.cancel') }));
    await fireEvent.click(openButton);
    expect((await publication()).checked).toBe(false);
  });

  it.each([false, true])('sends the public copy only with the tick (%s)', async (allowed) => {
    submitLayoutReport.mockClear();
    const file = (filename: string) => ({ filename, mimeType: 'text/x-tex', content: new Uint8Array(1) });
    render(LayoutReportButton, { kind: 'exam', title: 'Exam', collectFiles: async () => [file('exam.tex'), file('exam-public.tex')] });
    await fireEvent.click(screen.getByRole('button', { name: translate('layoutReport.button') }));
    await screen.findByText(/^exam\.tex/);
    if (allowed) await fireEvent.click(await publication());
    expect(screen.queryByText(/^exam-public\.tex/) !== null).toBe(allowed);
    await fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(translate('layoutReport.dialog.consent').slice(0, 40)) }));
    for (const box of screen.getAllByRole('textbox')) await fireEvent.input(box, { target: { value: 'x' } });
    await fireEvent.click(screen.getByRole('button', { name: translate('layoutReport.dialog.submit') }));
    await vi.waitFor(() => expect(submitLayoutReport).toHaveBeenCalledTimes(1));
    const [sent] = submitLayoutReport.mock.calls[0] as unknown as [{ allowPublication: boolean; files: { filename: string }[] }];
    expect(sent.allowPublication).toBe(allowed);
    expect(sent.files.map((f) => f.filename)).toEqual(allowed ? ['exam.tex', 'exam-public.tex'] : ['exam.tex']);
  });

  it('sends own attachments with a similar or the same name without the tick', async () => {
    submitLayoutReport.mockClear();
    const file = (filename: string, mimeType: string) => ({ filename, mimeType, content: new Uint8Array(1) });
    const own = [file('graph-public.tex', 'application/octet-stream'), file('exam-public.tex', 'application/octet-stream')];
    render(LayoutReportButton, { kind: 'exam', title: 'Exam', collectFiles: async () => [...own, file('exam-public.tex', 'text/x-tex')] });
    await fireEvent.click(screen.getByRole('button', { name: translate('layoutReport.button') }));
    await screen.findByText(/^graph-public\.tex/);
    await fireEvent.click(screen.getByRole('checkbox', { name: new RegExp(translate('layoutReport.dialog.consent').slice(0, 40)) }));
    for (const box of screen.getAllByRole('textbox')) await fireEvent.input(box, { target: { value: 'x' } });
    await fireEvent.click(screen.getByRole('button', { name: translate('layoutReport.dialog.submit') }));
    await vi.waitFor(() => expect(submitLayoutReport).toHaveBeenCalledTimes(1));
    const [sent] = submitLayoutReport.mock.calls[0] as unknown as [{ files: unknown[] }];
    expect(sent.files).toEqual(own);
  });
});
