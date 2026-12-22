import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { db, vaultTables } from '../src/lib/db/db';
import { clearWorkspaceAndSignOut, confirmWorkspaceClear } from '../src/lib/services/archiveService';
import { setLocale } from '../src/lib/i18n';

const post = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('#lib/api/client', async (orig) => ({ ...(await orig<object>()), api: { post } }));

const confirm = vi.hoisted(() => vi.fn(async (_message: string, _opts?: unknown) => false));
vi.mock('../src/lib/stores/appDialogs', async (orig) => ({ ...(await orig<object>()), askConfirm: confirm }));

// Clearing the workspace must name the rows that exist only in this browser (issue #450).
describe('confirmWorkspaceClear', () => {
  beforeEach(async () => {
    await setLocale('en');
    if (!db.isOpen()) await db.open();
    await Promise.all(vaultTables().map((t) => t.clear()));
    confirm.mockClear();
  });

  it('asks plainly when nothing exists only here', async () => {
    expect(await confirmWorkspaceClear('Clear?')).toBe(false);
    expect(confirm).toHaveBeenCalledWith('Clear?', { severity: 'danger' });
  });

  it('names the count of local-only results, and a refusal clears nothing', async () => {
    await db.examStudents.bulkPut([
      { examId: 'e-1', pseudonymHmac: 'h-1' },
      { examId: 'e-1', pseudonymHmac: 'h-2' },
    ] as never);

    expect(await confirmWorkspaceClear('Clear?')).toBe(false);
    const message = confirm.mock.calls[0]![0];
    expect(message).toMatch(/^Clear\?\n\n/);
    expect(message).toContain('2 result entries');
    expect(await db.examStudents.count()).toBe(2);
  });
});

describe('clearWorkspaceAndSignOut', () => {
  it('empties the workspace and ends the server session', async () => {
    if (!db.isOpen()) await db.open();
    await db.examStudents.put({ examId: 'e-1', pseudonymHmac: 'h-1' } as never);

    await clearWorkspaceAndSignOut();

    expect(await db.examStudents.count()).toBe(0);
    expect(post).toHaveBeenCalledWith('/auth/logout', undefined, { silentError: true });
  });
});
