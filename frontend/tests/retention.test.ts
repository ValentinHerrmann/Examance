import { describe, expect, it } from 'vitest';
import { DEFAULT_RETENTION_WINDOW, defaultRetentionUntil, retentionBounds, retentionError } from '../src/lib/exam/retention';
import { checkRetention } from '../src/lib/gdpr/retention';

// Regression (#466): a cleared date was sent as "" (refused on every autosave retry) and out-of-window dates showed raw server text.
describe('retentionError', () => {
  const now = new Date(Date.UTC(2026, 11, 14, 12));

  it('refuses an empty field', () => {
    expect(retentionError('', DEFAULT_RETENTION_WINDOW, now)).toBe('required');
  });

  it('refuses a past date and accepts today', () => {
    expect(retentionError('2026-12-13', DEFAULT_RETENTION_WINDOW, now)).toBe('past');
    expect(retentionError('2026-12-14', DEFAULT_RETENTION_WINDOW, now)).toBeNull();
  });

  it('refuses a date more than ten years ahead', () => {
    expect(retentionError('2036-12-11', DEFAULT_RETENTION_WINDOW, now)).toBeNull();
    expect(retentionError('2036-12-12', DEFAULT_RETENTION_WINDOW, now)).toBe('tooFar');
  });

  it('follows the window the server sends in its capabilities', () => {
    const window = { minDays: 7, maxDays: 730 };
    expect(retentionError('2026-12-14', window, now)).toBe('tooSoon');
    expect(retentionError('2026-12-21', window, now)).toBeNull();
    expect(retentionError('2028-12-13', window, now)).toBeNull();
    expect(retentionError('2028-12-14', window, now)).toBe('tooFar');
    expect(retentionError('2026-12-13', window, now)).toBe('past');
  });
});

describe('defaultRetentionUntil', () => {
  const now = Date.UTC(2026, 11, 14, 12);

  it('is one year ahead as a UTC day, kept a day inside the server window', () => {
    expect(defaultRetentionUntil(now)).toBe('2027-12-14');
    expect(defaultRetentionUntil(now, { minDays: 0, maxDays: 30 })).toBe('2027-01-12');
    expect(defaultRetentionUntil(now, { minDays: 400, maxDays: 3650 })).toBe('2028-01-19');
    expect(defaultRetentionUntil(now, { minDays: 5, maxDays: 5 })).toBe('2026-12-19');
  });
});

// Regression (#466): the window was judged on the browser's local day while the server checks its UTC day.
describe('retention window on the UTC day', () => {
  it('judges a date by the UTC day, also late in the local evening', () => {
    const utcNextDay = new Date(Date.UTC(2026, 11, 15, 0, 30));
    expect(retentionError('2026-12-14', DEFAULT_RETENTION_WINDOW, utcNextDay)).toBe('past');
    expect(retentionError('2026-12-15', DEFAULT_RETENTION_WINDOW, utcNextDay)).toBeNull();
    expect(retentionBounds({ minDays: 1, maxDays: 2 }, utcNextDay)).toEqual({ earliest: '2026-12-16', latest: '2026-12-17' });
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
