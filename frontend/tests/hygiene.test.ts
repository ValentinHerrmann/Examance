import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('#lib/api/client', () => ({ api: { post } }));

import { get } from 'svelte/store';
import { signOutFailed } from '../src/lib/auth/signOut';
import { lockSession, remainingUntilLock } from '../src/lib/db/hygiene';
import { db, vaultTables } from '../src/lib/db/db';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';

const HOUR = 60 * 60 * 1000;

describe('idle lock across tabs', () => {
  it('counts from the newest activity of any tab', () => {
    const now = 10 * HOUR;
    // This tab idle for 61 minutes, another tab active a minute ago: no lock yet.
    expect(remainingUntilLock(now - HOUR - 60_000, now - 60_000, now)).toBe(HOUR - 60_000);
    expect(remainingUntilLock(now - 60_000, 0, now)).toBe(HOUR - 60_000);
  });

  it('locks only once every tab has been idle for the full timeout', () => {
    const now = 10 * HOUR;
    expect(remainingUntilLock(now - HOUR, now - HOUR - 5_000, now)).toBeLessThanOrEqual(0);
  });
});

describe('lock vs sign-out', () => {
  beforeEach(() => post.mockClear());

  it('the idle lock keeps the server session for a resume', async () => {
    await lockSession({ signOut: false });
    expect(post).not.toHaveBeenCalled();
  });

  it('every other lock revokes the session, even when handed a click event', async () => {
    await lockSession();
    await lockSession({ type: 'click' } as never);
    expect(post).toHaveBeenCalledTimes(2);
    expect(post).toHaveBeenCalledWith('/auth/logout', undefined, { silentError: true });
  });

  it('remembers a sign-out that did not reach the server until one does', async () => {
    post.mockRejectedValueOnce(new Error('offline'));
    await lockSession();
    expect(get(signOutFailed)).toBe(true);
    await lockSession();
    expect(get(signOutFailed)).toBe(false);
  });
});

describe('the all-server lock wipe (issue #450)', () => {
  beforeEach(async () => {
    if (!db.isOpen()) await db.open();
    await Promise.all(vaultTables().map((t) => t.clear()));
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
  });

  it('drops the server cache when nothing exists only here', async () => {
    await db.exams.put({ id: 'e-1' } as never);

    await lockSession({ signOut: false });

    expect(await db.exams.count()).toBe(0);
  });

  it('keeps stray local results and browser trash, the only copy until the banner moves them', async () => {
    await db.exams.put({ id: 'e-1' } as never);
    await db.examStudents.put({ examId: 'e-1', pseudonymHmac: 'h-1' } as never);
    const entry = { id: 'tr-1', groupId: 'g-1', kind: 'student', examId: 'e-1', deletedAt: '2026-01-01T00:00:00Z', purgeAfter: '2999-01-01T00:00:00Z', rows: {} };
    await db.trash.put(entry as never);

    await lockSession();

    expect(await db.examStudents.count()).toBe(1);
    expect(await db.trash.count()).toBe(1);
    expect(await db.exams.count()).toBe(0);
  });
});
