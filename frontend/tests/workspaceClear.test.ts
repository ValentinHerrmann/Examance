import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { db, vaultTables } from '../src/lib/db/db';
import { confirmWorkspaceClear } from '../src/lib/services/archiveService';
import { setLocale } from '../src/lib/i18n';

// Clearing the workspace must name the rows that exist only in this browser (issue #450).
describe('confirmWorkspaceClear', () => {
  const confirm = vi.fn(() => false);

  beforeEach(async () => {
    await setLocale('en');
    if (!db.isOpen()) await db.open();
    await Promise.all(vaultTables().map((t) => t.clear()));
    confirm.mockClear();
    vi.stubGlobal('confirm', confirm);
  });

  afterEach(() => vi.unstubAllGlobals());

  it('asks plainly when nothing exists only here', async () => {
    expect(await confirmWorkspaceClear('Clear?')).toBe(false);
    expect(confirm).toHaveBeenCalledWith('Clear?');
  });

  it('names the count of local-only results, and a refusal clears nothing', async () => {
    await db.examStudents.bulkPut([
      { examId: 'e-1', pseudonymHmac: 'h-1' },
      { examId: 'e-1', pseudonymHmac: 'h-2' },
    ] as never);

    expect(await confirmWorkspaceClear('Clear?')).toBe(false);
    const message = (confirm.mock.calls[0] as unknown as [string])[0];
    expect(message).toMatch(/^Clear\?\n\n/);
    expect(message).toContain('2 result entries');
    expect(await db.examStudents.count()).toBe(2);
  });
});
