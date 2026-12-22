// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { translate } from '../../src/lib/i18n';

vi.mock('../../src/lib/legal/retentionPeriods', () => ({ fetchRetentionPeriods: async () => null }));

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
});
