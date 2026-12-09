import { describe, expect, it } from 'vitest';
import { REFRESH_MARGIN_MS, refreshDue } from '../src/lib/api/accessExpiry';

// Issue #414: a reload refreshes the session only when the access token is unknown or about to lapse.
describe('refreshDue', () => {
  const now = Date.parse('2026-12-09T10:00:00Z');

  it('refreshes when no expiry is known', () => {
    expect(refreshDue(null, now)).toBe(true);
  });

  it('refreshes when the stored value is unreadable', () => {
    expect(refreshDue('not a date', now)).toBe(true);
  });

  it('refreshes when the token has expired', () => {
    expect(refreshDue('2026-12-09T09:59:00Z', now)).toBe(true);
  });

  it('refreshes inside the margin before expiry', () => {
    expect(refreshDue(new Date(now + REFRESH_MARGIN_MS - 1).toISOString(), now)).toBe(true);
  });

  it('skips the refresh while the token is good for longer than the margin', () => {
    expect(refreshDue(new Date(now + REFRESH_MARGIN_MS).toISOString(), now)).toBe(false);
    expect(refreshDue('2026-12-09T10:13:00+00:00', now)).toBe(false);
  });
});
