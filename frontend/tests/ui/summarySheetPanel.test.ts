// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte';

const renderExamSummaryPdf = vi.hoisted(() => vi.fn(async () => new Uint8Array([1])));
vi.mock('#lib/export/examExport', () => ({ renderExamSummaryPdf }));
vi.mock('#lib/latex/pdfPreview', () => ({ pdfBytesToUrl: () => 'blob:sheet' }));
vi.mock('#lib/components/PdfEmbedViewer.svelte', async () => ({ default: (await import('../mocks/Empty.svelte')).default }));

import SummarySheetPanel from '../../src/lib/components/export/SummarySheetPanel.svelte';
import { translate } from '../../src/lib/i18n';

afterEach(cleanup);

it('creates the summary sheet on a click, not on a visit', async () => {
  const view = render(SummarySheetPanel, { examId: 'e1', fileExam: {} });
  expect(renderExamSummaryPdf).not.toHaveBeenCalled();
  await fireEvent.click(view.getByRole('button', { name: translate('exam.archive.pdfCreate') }));
  await waitFor(() => expect(view.getByRole('link', { name: translate('exam.archive.pdfDownload') }).getAttribute('href')).toBe('blob:sheet'));
});
