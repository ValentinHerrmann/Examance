// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte';

vi.mock('#lib/export/examExport', () => ({ renderCombinedGradedPdf: vi.fn(async () => ({ pdf: new Uint8Array([1]), pageCount: 2, warnings: [] })) }));
vi.mock('#lib/latex/pdfPreview', () => ({ pdfBytesToUrl: () => 'blob:graded' }));
vi.mock('#lib/components/PdfEmbedViewer.svelte', async () => ({ default: (await import('../mocks/Empty.svelte')).default }));

import GradedPdfPanel from '../../src/lib/components/export/GradedPdfPanel.svelte';
import { translate } from '../../src/lib/i18n';

afterEach(cleanup);

it('stops offering the graded PDF after switching single/double-sided', async () => {
  const view = render(GradedPdfPanel, { examId: 'e1', fileExam: {}, hasReviews: false });
  const download = () => view.getByLabelText(translate('exam.archive.gradedDownload'));
  await fireEvent.click(view.getAllByRole('button', { name: translate('exam.archive.gradedCreate') })[0]);
  await waitFor(() => expect(download().getAttribute('href')).toBe('blob:graded'));
  await fireEvent.click(view.getByRole('radio', { name: new RegExp(translate('exam.archive.gradedSimplex')) }));
  expect(download().getAttribute('href')).toBeNull();
  expect(view.getByText(translate('exam.archive.gradedOutdated'))).toBeTruthy();
});
