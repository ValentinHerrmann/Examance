// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { translate } from '../../src/lib/i18n';
import type { CriterionSheet } from '../../src/lib/api/criterionSheets';

const updateCriterionSheet = vi.fn();
vi.mock('../../src/lib/api/criterionSheets', () => ({ updateCriterionSheet: (...args: unknown[]) => updateCriterionSheet(...args) }));
const askConfirm = vi.fn(async () => false);
vi.mock('../../src/lib/stores/appDialogs', async (orig) => ({ ...(await orig<object>()), askConfirm: (...args: unknown[]) => askConfirm(...(args as [])) }));

const { default: RubricEditor } = await import('../../src/lib/components/rubrics/RubricEditor.svelte');

const sheet: CriterionSheet = {
  id: 's1',
  name: 'Talk',
  content: { mode: 'points', levels: [0, 1, 2], grades: [{ id: 'g', title: 'Note', sections: [{ id: 's', title: 'A', rows: [{ id: 'r', kind: 'criterion', title: 'K' }] }] }] },
  isPublic: false,
  copiedFromId: null,
  updateAvailable: null,
  updatedAt: 't1',
};

beforeEach(() => {
  document.body.innerHTML = '<div class="app-main"></div>';
  updateCriterionSheet.mockReset();
  askConfirm.mockClear();
});
afterEach(cleanup);

describe('RubricEditor (#465)', () => {
  it('saves on top of the version it read, then on top of its own save', async () => {
    updateCriterionSheet.mockImplementation(async (_id: string, changes: { name: string }) => ({ ...sheet, name: changes.name, updatedAt: `after-${changes.name}` }));
    render(RubricEditor, { sheet, onSaved: vi.fn(), onClose: vi.fn() });
    await tick();
    const name = screen.getAllByLabelText(translate('rubrics.editor.name'), { exact: false })[0] as HTMLInputElement;
    await fireEvent.input(name, { target: { value: 'Talk 2' } });
    await vi.waitFor(() => expect(updateCriterionSheet).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(updateCriterionSheet.mock.calls[0][2]).toBe('t1');
    await fireEvent.input(name, { target: { value: 'Talk 3' } });
    await vi.waitFor(() => expect(updateCriterionSheet).toHaveBeenCalledTimes(2), { timeout: 3000 });
    expect(updateCriterionSheet.mock.calls[1][2]).toBe('after-Talk 2');
  });

  it('asks before closing when an edit made during a refused save still waits', async () => {
    let refuse!: (err: Error) => void;
    updateCriterionSheet.mockImplementation(() => new Promise((_resolve, reject) => (refuse = reject)));
    const onClose = vi.fn();
    render(RubricEditor, { sheet, onSaved: vi.fn(), onClose });
    await tick();
    const name = screen.getAllByLabelText(translate('rubrics.editor.name'), { exact: false })[0] as HTMLInputElement;
    await fireEvent.input(name, { target: { value: 'Talk 2' } });
    await vi.waitFor(() => expect(updateCriterionSheet).toHaveBeenCalledTimes(1), { timeout: 3000 });
    // Typed while the save runs, then closed at once: the save is refused and the edit is still waiting.
    await fireEvent.input(name, { target: { value: 'Talk 3' } });
    await fireEvent.click(screen.getByRole('button', { name: translate('common.close') }));
    refuse(new Error('changed elsewhere'));
    await vi.waitFor(() => expect(askConfirm).toHaveBeenCalledWith(translate('rubrics.editor.closeUnsaved'), expect.anything()));
    expect(onClose).not.toHaveBeenCalled();
  });
});
