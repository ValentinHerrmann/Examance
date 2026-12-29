// @vitest-environment jsdom
/** Regression: cards that refuse an invalid entry said "Saved" although nothing was stored. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_OMR_PARAMS } from '../../src/lib/grading/omrSettings';
import { translate } from '../../src/lib/i18n';
import type { ExamRecord } from '../../src/lib/db/schema';

const saveAccountPackages = vi.fn();
vi.mock('../../src/lib/latex/packageSettings', () => ({
  fetchAccountPackages: async () => [{ kind: 'package', name: 'tikz', options: '' }],
  getAllSubjectPackages: () => false,
  getTemplatePackages: async () => ({ packages: [] }),
  saveAccountPackages: (...args: unknown[]) => saveAccountPackages(...args),
}));
const saveExamLayout = vi.fn();
vi.mock('../../src/lib/exam/saveExamLayout', () => ({ saveExamLayout: (...args: unknown[]) => saveExamLayout(...args) }));

const { default: OmrDetectionSettingsCard } = await import('../../src/lib/components/settings/OmrDetectionSettingsCard.svelte');
const { default: AccountPackagesCard } = await import('../../src/lib/components/latex-packages/AccountPackagesCard.svelte');
const { default: GradingKeyPanel } = await import('../../src/lib/components/stats/GradingKeyPanel.svelte');
const { omrSettingsStore } = await import('../../src/lib/stores/omrSettings');

afterEach(cleanup);

const shows = (key: 'common.saveInvalid' | 'common.saved') => waitFor(() => expect(screen.getAllByText(translate(key)).length).toBeGreaterThan(0), { timeout: 3000 });

describe('an entry that is not stored', () => {
  const omr = () =>
    render(OmrDetectionSettingsCard, {
      profile: { params: DEFAULT_OMR_PARAMS, source: 'default', revision: 1 } as never,
      onSave: (params) => omrSettingsStore.save(params),
      onReset: () => {},
    });
  const field = (container: HTMLElement) => [...container.querySelectorAll<HTMLInputElement>('input[type="number"]')].find((el) => !el.disabled)!;

  it('MC recognition says so, and stops once the stored value is back', async () => {
    const { container } = omr();
    const input = field(container);
    const before = input.value;
    await fireEvent.input(input, { target: { value: '9999' } });
    await shows('common.saveInvalid');
    expect(screen.queryByText(translate('common.saved'))).toBeNull();
    await fireEvent.input(input, { target: { value: before } });
    await shows('common.saved');
  });

  it('MC recognition: resetting drops an invalid entry too', async () => {
    const { container } = omr();
    const input = field(container);
    const before = input.value;
    await fireEvent.input(input, { target: { value: '9999' } });
    await fireEvent.click(screen.getByRole('button', { name: translate('settings.omr.reset') }));
    expect(input.value).toBe(before);
  });

  it('LaTeX packages say so', async () => {
    render(AccountPackagesCard);
    const name = await screen.findByDisplayValue('tikz');
    await fireEvent.input(name, { target: { value: '' } });
    await shows('common.saveInvalid');
    expect(saveAccountPackages).not.toHaveBeenCalled();
  });

  it('the grading key says so', async () => {
    render(GradingKeyPanel, { exam: { id: 'e' } as ExamRecord, onPreview: vi.fn(), onSaved: vi.fn() });
    const cutoffs = screen.getAllByRole('spinbutton') as HTMLInputElement[];
    await fireEvent.input(cutoffs[0], { target: { value: '1' } });
    await fireEvent.change(cutoffs[0], { target: { value: '1' } });
    await shows('common.saveInvalid');
    expect(saveExamLayout).not.toHaveBeenCalled();
  });
});
