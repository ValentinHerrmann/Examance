// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/svelte';
import { afterEach, expect, it, vi } from 'vitest';
import { bump, newReport } from '../../src/lib/archive/report';
import { translate } from '../../src/lib/i18n';
import { archiveReportPrompt } from '../../src/lib/stores/archiveReport';

vi.mock('$app/navigation', () => ({ onNavigate: vi.fn() }));
const { default: ArchiveReportModal } = await import('../../src/lib/components/storage/ArchiveReportModal.svelte');

afterEach(cleanup);

it.each([
  ['alreadyPresent', 'workspace.archiveReport.importComplete'],
  ['keptExisting', 'workspace.archiveReport.importKeptExisting'],
] as const)('an import whose grades are %s shows %s', async (outcome, text) => {
  document.body.innerHTML = '<div class="app-main"></div>';
  const report = newReport('import');
  bump(report, 'grades', outcome);
  archiveReportPrompt.set({ report, close: vi.fn() } as never);
  render(ArchiveReportModal);
  expect(await screen.findByText(translate(text))).toBeTruthy();
});
