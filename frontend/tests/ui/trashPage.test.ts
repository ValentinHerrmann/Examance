// @vitest-environment jsdom
import 'fake-indexeddb/auto'; // In-memory IndexedDB, before the Dexie module
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/svelte';
import { translate } from '../../src/lib/i18n';
import { db } from '../../src/lib/db/db';
import { storagePolicyStore } from '../../src/lib/stores/storagePolicy';
import type { LocalTrashRecord } from '../../src/lib/db/schema';

const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();
const deleted_at = inDays(-1);
const purge_after = inDays(6);
const server = {
  listServerTrash: vi.fn(async () => ({
    grace_days: 7,
    groups: [{ group_id: 'g1', deleted_at, purge_after, entries: [{ id: 'entry-1', kind: 'exam', label: { exam_id: 'exam-1', exam_title: 'Optik' }, deleted_at, purge_after }] }],
  })),
  restoreServerGroup: vi.fn(async () => ({ restored: { exams: 1 }, skipped: [] })),
  purgeServerGroup: vi.fn(async () => {}),
};
vi.mock('../../src/lib/trash/api', async (original) => ({ ...(await original<object>()), ...server }));
vi.mock('../../src/lib/stores/session', async (original) => ({ ...(await original<object>()), awaitSessionReady: async () => {} }));
vi.mock('../../src/lib/repositories/examRepository', () => ({ examRepository: { getAll: async () => [], getWithExercises: async () => ({ exam: { id: 'exam-1' } }) } }));

const { default: TrashPage } = await import('../../src/routes/trash/+page.svelte');

const button = (key: 'trash.restore' | 'trash.purge') => screen.getByRole('button', { name: translate(key) });

describe('Trash page with one deleted exam in both trashes', () => {
  beforeEach(async () => {
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    await db.trash.clear();
    await db.trash.put({ id: 'entry-1', groupId: 'g1', kind: 'exam', examId: 'exam-1', deletedAt: deleted_at, purgeAfter: purge_after, rows: {} } as LocalTrashRecord);
    render(TrashPage);
    await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(2));
  });
  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it('shows the server part and the browser part of the same entry side by side', () => {
    expect(screen.getAllByText(translate('trash.kind.exam', { exam: 'Optik' }))).toHaveLength(2);
    expect(screen.getAllByText(translate('trash.inBrowser'))).toHaveLength(1);
  });

  it.each([
    ['trash.restore', server.restoreServerGroup],
    ['trash.purge', server.purgeServerGroup],
  ] as const)('%s covers both parts', async (label, onServer) => {
    await fireEvent.click(button(label));
    await fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: translate(label) }));
    await waitFor(async () => expect(await db.trash.count()).toBe(0));
    expect(onServer).toHaveBeenCalledWith('g1');
  });
});
