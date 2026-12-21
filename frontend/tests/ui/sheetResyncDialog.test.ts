// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { translate } from '../../src/lib/i18n';
import { ApiError } from '../../src/lib/api/client';
import type { CriterionSheet } from '../../src/lib/api/criterionSheets';
import type { RubricContent } from '../../src/lib/db/schema';

const previewCriterionSheetResync = vi.fn();
const resyncCriterionSheet = vi.fn();
const getCriterionSheet = vi.fn();
vi.mock('../../src/lib/api/criterionSheets', () => ({
  previewCriterionSheetResync: (...args: unknown[]) => previewCriterionSheetResync(...args),
  getCriterionSheet: (...args: unknown[]) => getCriterionSheet(...args),
  resyncCriterionSheet: (...args: unknown[]) => resyncCriterionSheet(...args),
}));

const { default: SheetResyncDialog } = await import('../../src/lib/components/rubrics/SheetResyncDialog.svelte');

const content = (title: string): RubricContent => ({ mode: 'points', levels: [0, 1, 2], grades: [{ id: 'g', title: 'Note', sections: [{ id: 's', title: 'A', rows: [{ id: 'r', kind: 'criterion', title }] }] }] });
const sheet: CriterionSheet = { id: 's1', name: 'Talk', content: content('K'), isPublic: false, copiedFromId: 'src', updateAvailable: true, updatedAt: 't1' };
const preview = (title: string, fp: string) => ({ sourceName: 'Talk', sourceContent: content(title), sourceFingerprint: fp, locallyModified: false });
const confirm = () => screen.getByRole('button', { name: translate('rubrics.resyncPreview.confirm') });

beforeEach(() => {
  document.body.innerHTML = '<div class="app-main"></div>';
  previewCriterionSheetResync.mockReset();
  resyncCriterionSheet.mockReset();
  getCriterionSheet.mockReset();
  getCriterionSheet.mockResolvedValue(sheet);
});
afterEach(cleanup);

describe('SheetResyncDialog (#477)', () => {
  it('takes the previewed source and shows the new preview when the source changed since', async () => {
    previewCriterionSheetResync.mockResolvedValueOnce(preview('K2', 'fp1')).mockResolvedValueOnce(preview('K3', 'fp2'));
    resyncCriterionSheet.mockRejectedValueOnce(new ApiError(409, 'ERR_CRITERION_SHEET_SOURCE_CHANGED', 'changed')).mockResolvedValueOnce({ ...sheet, content: content('K3') });
    const onDone = vi.fn();
    const onClose = vi.fn();
    render(SheetResyncDialog, { sheet, onDone, onClose });
    await vi.waitFor(() => expect((confirm() as HTMLButtonElement).disabled).toBe(false));
    expect(screen.getByText(translate('gradebook.resync.kinds.rowChanged', { title: 'K2' }))).toBeTruthy();
    await fireEvent.click(confirm());
    await vi.waitFor(() => expect(screen.getByText(translate('rubrics.resyncPreview.sourceChanged'))).toBeTruthy());
    expect(resyncCriterionSheet).toHaveBeenCalledWith('s1', { sourceFingerprint: 'fp1', force: false });
    await vi.waitFor(() => expect(screen.getByText(translate('gradebook.resync.kinds.rowChanged', { title: 'K3' }))).toBeTruthy());
    expect(onDone).not.toHaveBeenCalled();
    await fireEvent.click(confirm());
    await vi.waitFor(() => expect(onDone).toHaveBeenCalled());
    expect(resyncCriterionSheet).toHaveBeenLastCalledWith('s1', { sourceFingerprint: 'fp2', force: false });
    expect(onClose).toHaveBeenCalled();
  });

  it('diffs against the freshly loaded copy after a 409', async () => {
    previewCriterionSheetResync.mockResolvedValueOnce(preview('K2', 'fp1')).mockResolvedValueOnce(preview('K2', 'fp1'));
    resyncCriterionSheet.mockRejectedValueOnce(new ApiError(409, 'ERR_CRITERION_SHEET_CHANGED', 'edited'));
    getCriterionSheet.mockResolvedValue({ ...sheet, content: content('K2') });
    render(SheetResyncDialog, { sheet, onDone: vi.fn(), onClose: vi.fn() });
    await vi.waitFor(() => expect((confirm() as HTMLButtonElement).disabled).toBe(false));
    expect(screen.getByText(translate('gradebook.resync.kinds.rowChanged', { title: 'K2' }))).toBeTruthy();
    await fireEvent.click(confirm());
    await vi.waitFor(() => expect(screen.getByText(translate('rubrics.resyncPreview.noChanges'))).toBeTruthy());
  });

  it('does not claim the copy matches when only unlisted parts differ', async () => {
    const other = { ...content('K'), levels: [0, 1, 2, 3] };
    previewCriterionSheetResync.mockResolvedValueOnce({ ...preview('K', 'fp1'), sourceContent: { ...other, mode: 'grades' as const } });
    render(SheetResyncDialog, { sheet: { ...sheet, content: { ...other, mode: 'grades' as const, levels: [0, 1] } }, onDone: vi.fn(), onClose: vi.fn() });
    await vi.waitFor(() => expect(screen.getByText(translate('rubrics.resyncPreview.otherChanges'))).toBeTruthy());
    expect(screen.queryByText(translate('rubrics.resyncPreview.noChanges'))).toBeNull();
  });
});
