import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';

const post = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock('#lib/api/client', () => ({ api: { post } }));

import { lockSession, remainingUntilLock } from '../src/lib/db/hygiene';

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
});
