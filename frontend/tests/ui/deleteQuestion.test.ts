// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import type { GradeItemRecord } from '../../src/lib/db/schema';
import { schemeFromTemplate } from '../../src/lib/gradebook/schemes';
import { translate } from '../../src/lib/i18n';

const mocks = vi.hoisted(() => ({ waitingTeams: vi.fn(), closeSignup: vi.fn(), remove: vi.fn() }));
vi.mock('../../src/lib/gradebook/teamSignupSync', () => ({ waitingTeams: mocks.waitingTeams, closeSignup: mocks.closeSignup }));
vi.mock('../../src/lib/sharing/sheetShare', () => ({ revokeSheetUse: vi.fn(async () => {}) }));
vi.mock('../../src/lib/repositories/gradebookRepository', () => ({ gradeItemRepository: { delete: mocks.remove, getByCourse: async () => [] } }));

const { default: GradeItemDialog } = await import('../../src/lib/components/gradebook/GradeItemDialog.svelte');
const { default: ItemSettingsTab } = await import('../../src/lib/components/gradebook/ItemSettingsTab.svelte');

const scheme = schemeFromTemplate('simple', (k) => k);
const item = { id: 'i', courseId: 'c', title: 'Referat', type: 'project', rubricGroup: 'g', rubric: { sheetId: 's', sheetName: 'Referat', gradeId: 'n', content: { mode: 'points', levels: [0, 1], grades: [{ id: 'n', title: 'Note', sections: [] }] } } } as unknown as GradeItemRecord;
const common = { courseTitle: 'C', scheme, members: [], entries: [], onSaved: vi.fn() };
const waitingText = (count: number) => translate('gradebook.signup.waitingDeleted', { count });

describe.each([
  ['the gradebook', translate('gradebook.item.delete'), (onDeleted: () => void) => render(GradeItemDialog, { ...common, courseId: 'c', item, key: null, onDeleted, onClose: vi.fn() })],
  ['the Settings tab', translate('gradebook.sheetUse.delete'), (onDeleted: () => void) => render(ItemSettingsTab, { ...common, items: [item], keyOf: () => null, onDeleted })],
])('deleting a sheet from %s', (_where, label, show) => {
  beforeEach(() => {
    document.body.innerHTML = '<div class="app-main"></div>';
    Object.values(mocks).forEach((fn) => fn.mockReset().mockResolvedValue(undefined));
  });
  afterEach(cleanup);

  it('names the teams that are not in the plan yet, and asks again when more came in', async () => {
    mocks.waitingTeams.mockResolvedValueOnce(4).mockResolvedValue(5);
    const onDeleted = vi.fn();
    show(onDeleted);
    await fireEvent.click(screen.getByRole('button', { name: label }));
    await vi.waitFor(() => expect(document.body.textContent).toContain(waitingText(4)));
    const confirm = () => fireEvent.click(screen.getAllByRole('button', { name: label }).at(-1)!);
    await confirm();
    await vi.waitFor(() => expect(document.body.textContent).toContain(waitingText(5)));
    expect(document.body.textContent).toContain(translate('gradebook.signup.waitingGrew'));
    expect(mocks.remove).not.toHaveBeenCalled();
    await vi.waitFor(() => expect((screen.getAllByRole('button', { name: label }).at(-1) as HTMLButtonElement).disabled).toBe(false));
    await confirm();
    await vi.waitFor(() => expect(onDeleted).toHaveBeenCalled());
    expect(mocks.closeSignup).toHaveBeenCalledTimes(1);
  });

  it('says so and does not ask when the waiting teams cannot be read', async () => {
    mocks.waitingTeams.mockRejectedValue(new Error('offline'));
    show(vi.fn());
    await fireEvent.click(screen.getByRole('button', { name: label }));
    await vi.waitFor(() => expect(document.body.textContent).toContain(translate('gradebook.signup.waitingFailed')));
    expect(screen.queryByText(translate('common.cancel'), { selector: '[role=alertdialog] *' })).toBeNull();
    expect(mocks.remove).not.toHaveBeenCalled();
  });
});
