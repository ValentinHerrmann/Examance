// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { translate } from '../../src/lib/i18n';
import type { CriterionSheet } from '../../src/lib/api/criterionSheets';

const updateCriterionSheet = vi.fn();
const getCriterionSheet = vi.fn();
vi.mock('../../src/lib/api/criterionSheets', () => ({
  updateCriterionSheet: (...args: unknown[]) => updateCriterionSheet(...args),
  getCriterionSheet: (...args: unknown[]) => getCriterionSheet(...args),
}));
vi.mock('$app/navigation', () => ({ onNavigate: vi.fn() }));
const askConfirm = vi.fn(async () => false);
vi.mock('../../src/lib/stores/appDialogs', async (orig) => ({ ...(await orig<object>()), askConfirm: (...args: unknown[]) => askConfirm(...(args as [])) }));

const { default: RubricEditor } = await import('../../src/lib/components/rubrics/RubricEditor.svelte');
const { default: AppDialogHost } = await import('../../src/lib/components/common/AppDialogHost.svelte');
const { dialogQueue } = await import('../../src/lib/stores/appDialogs');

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
  getCriterionSheet.mockReset();
  askConfirm.mockClear();
  dialogQueue.set([]);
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

  it('closing without an edit writes nothing', async () => {
    const onClose = vi.fn();
    render(RubricEditor, { sheet, onSaved: vi.fn(), onClose });
    await tick();
    await fireEvent.click(screen.getByRole('button', { name: translate('common.close') }));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(updateCriterionSheet).not.toHaveBeenCalled();
  });

  // Regression: unreadable levels left "Saved" on screen and closed without a question.
  it('says that unreadable levels are not saved and asks before closing', async () => {
    updateCriterionSheet.mockResolvedValue({ ...sheet, updatedAt: 't2' });
    const onClose = vi.fn();
    render(RubricEditor, { sheet, onSaved: vi.fn(), onClose });
    await tick();
    await fireEvent.input(screen.getByDisplayValue('0, 1, 2'), { target: { value: '0, x' } });
    await vi.waitFor(() => expect(screen.getAllByText(translate('common.saveInvalid')).length).toBeGreaterThan(0), { timeout: 3000 });
    await fireEvent.click(screen.getByRole('button', { name: translate('common.close') }));
    await vi.waitFor(() => expect(askConfirm).toHaveBeenCalledWith(translate('rubrics.editor.closeInvalid'), expect.anything()));
    expect(onClose).not.toHaveBeenCalled();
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

  describe('a sheet saved elsewhere meanwhile', () => {
    const stale = () => Object.assign(new Error('changed'), { status: 412, code: 'ERR_SEALED_ROW_STALE' });
    const theirs: CriterionSheet = { ...sheet, name: 'Theirs', updatedAt: 't2' };

    async function editIntoConflict() {
      updateCriterionSheet.mockRejectedValueOnce(stale()).mockImplementation(async (_id: string, changes: { name: string }) => ({ ...sheet, name: changes.name, updatedAt: 't3' }));
      getCriterionSheet.mockResolvedValue(theirs);
      const onSaved = vi.fn();
      render(RubricEditor, { sheet, onSaved, onClose: vi.fn() });
      render(AppDialogHost);
      await tick();
      const name = screen.getAllByLabelText(translate('rubrics.editor.name'), { exact: false })[0] as HTMLInputElement;
      await fireEvent.input(name, { target: { value: 'Mine' } });
      await screen.findByRole('button', { name: translate('common.saveConflict.keepMine') }, { timeout: 3000 });
      return { name, onSaved };
    }

    it('keep my changes saves over the newer version', async () => {
      await editIntoConflict();
      await fireEvent.click(screen.getByRole('button', { name: translate('common.saveConflict.keepMine') }));
      await vi.waitFor(() => expect(updateCriterionSheet).toHaveBeenCalledTimes(2));
      expect(updateCriterionSheet.mock.calls[1][1]).toMatchObject({ name: 'Mine' });
      expect(updateCriterionSheet.mock.calls[1][2]).toBe('t2');
    });

    it('decide later, then close: asks only whether to close unsaved, never about the conflict again', async () => {
      updateCriterionSheet.mockRejectedValue(stale());
      askConfirm.mockResolvedValueOnce(true);
      render(AppDialogHost);
      const editor = render(RubricEditor, { sheet, onSaved: vi.fn(), onClose: () => editor.unmount() });
      await tick();
      const name = screen.getAllByLabelText(translate('rubrics.editor.name'), { exact: false })[0] as HTMLInputElement;
      await fireEvent.input(name, { target: { value: 'Mine' } });
      await fireEvent.click(await screen.findByRole('button', { name: translate('common.saveConflict.later') }, { timeout: 3000 }));
      await vi.waitFor(() => expect(screen.queryByRole('button', { name: translate('common.saveConflict.later') })).toBeNull());
      await fireEvent.click(screen.getByRole('button', { name: translate('common.close') }));
      await vi.waitFor(() => expect(askConfirm).toHaveBeenCalledWith(translate('rubrics.editor.closeUnsaved'), expect.anything()));
      await vi.waitFor(() => expect(screen.queryByLabelText(translate('rubrics.editor.name'), { exact: false })).toBeNull());
      await new Promise((resolve) => setTimeout(resolve, 1000));
      expect(screen.queryByRole('button', { name: translate('common.saveConflict.later') })).toBeNull();
      expect(updateCriterionSheet).toHaveBeenCalledTimes(1);
    });

    it('take the saved version shows it and drops the edit', async () => {
      const { name, onSaved } = await editIntoConflict();
      await fireEvent.click(screen.getByRole('button', { name: translate('common.saveConflict.takeTheirs') }));
      await vi.waitFor(() => expect(onSaved).toHaveBeenCalledWith(theirs));
      expect(name.value).toBe('Theirs');
      expect(updateCriterionSheet).toHaveBeenCalledTimes(1);
    });
  });
});
