import { describe, expect, it } from 'vitest';
import { retentionError } from '../src/lib/exam/retention';
import { checkRetention } from '../src/lib/gdpr/retention';

// Regression (#466): a cleared date was sent as "" (refused on every autosave retry) and out-of-window dates showed raw server text.
describe('retentionError', () => {
  const now = new Date(2026, 11, 14, 12);

  it('refuses an empty field', () => {
    expect(retentionError('', now)).toBe('required');
  });

  it('refuses a past date and accepts today', () => {
    expect(retentionError('2026-12-13', now)).toBe('past');
    expect(retentionError('2026-12-14', now)).toBeNull();
  });

  it('refuses a date more than ten years ahead', () => {
    expect(retentionError('2036-12-11', now)).toBeNull();
    expect(retentionError('2036-12-12', now)).toBe('tooFar');
  });
});

// Regression (#476): the date was read as UTC midnight, so an exam showed expired from 01:00 local on its last day while the server keeps it all day.
describe('checkRetention', () => {
  it('counts local calendar days and expires only after the retention day', () => {
    const lateEvening = new Date(2026, 11, 13, 23, 30);
    expect(checkRetention('2026-12-13', lateEvening)).toMatchObject({ isExpired: false, daysRemaining: 0 });
    expect(checkRetention('2026-12-14', new Date(2026, 11, 13, 0, 30))).toMatchObject({ isExpired: false, daysRemaining: 1 });
    expect(checkRetention('2026-12-12', lateEvening)).toMatchObject({ isExpired: true, daysRemaining: -1 });
  });

  it('is not shifted by a daylight-saving change', () => {
    expect(checkRetention('2026-04-01', new Date(2026, 2, 1, 12)).daysRemaining).toBe(31);
  });
});
