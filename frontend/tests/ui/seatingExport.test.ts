// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { translate } from '../../src/lib/i18n';
import type { SeatingPlan } from '../../src/lib/db/schema';

const calls: string[] = [];
vi.mock('../../src/lib/gdpr/exportAudit', () => ({ logExportAction: vi.fn(async (target: string, format: string) => {
  calls.push(`audit:${target}:${format}`);
}) }));
vi.mock('../../src/lib/utils/download', () => ({ downloadBlob: vi.fn(() => {
  calls.push('download');
}) }));
vi.mock('../../src/lib/pdf/unicodeFont', () => ({ boldMeasure: vi.fn(async () => (text: string) => text.length * 6), embedUnicodeFonts: vi.fn() }));
vi.mock('../../src/lib/components/stats/chartExport', () => ({ PNG_4K: 3840, svgToPng: vi.fn(async () => new Blob(['png'])), svgToPdf: vi.fn(async () => new Blob(['pdf'])) }));

const { default: SeatingExportDialog } = await import('../../src/lib/components/participation/SeatingExportDialog.svelte');

const settle = async () => {
  for (let i = 0; i < 5; i++) await tick();
};
const plan: SeatingPlan = { id: 'p1', name: 'Raum 1', cols: 1, rows: 1, front: 'top', cells: ['seat'], seats: { '0': 's1' } } as SeatingPlan;

beforeEach(() => {
  document.body.innerHTML = '<div class="app-main"></div>';
  calls.length = 0;
});
afterEach(cleanup);

describe('SeatingExportDialog (#468)', () => {
  it('audit-logs the export under the course before the names leave the app', async () => {
    const { component } = render(SeatingExportDialog, { courseId: 'c1', courseTitle: '10a', names: new Map([['s1', 'Anna']]) });
    component.open(plan);
    await settle();
    await fireEvent.click(screen.getByRole('button', { name: translate('participation.export.download') }));
    await vi.waitFor(() => expect(calls).toEqual(['audit:c1:PNG', 'download']));
  });
});
