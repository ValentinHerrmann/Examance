import { describe, expect, it } from 'vitest';
import { formatDate } from '../src/lib/utils/format';

// Regression (#476): a bare ISO date was read as UTC midnight and printed as the previous day west of UTC.
describe('formatDate', () => {
  it('prints a date-only string as that calendar day in local time', () => {
    expect(formatDate('2026-08-19', 'de')).toBe(new Date(2026, 7, 19).toLocaleDateString('de-DE'));
  });

  it('still reads full timestamps and rejects junk', () => {
    expect(formatDate(new Date(2026, 0, 2, 9), 'en')).toBe(new Date(2026, 0, 2).toLocaleDateString('en-GB'));
    expect(formatDate('not a date', 'de')).toBe('');
  });
});
