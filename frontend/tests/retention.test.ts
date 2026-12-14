import { describe, expect, it } from 'vitest';
import { retentionError } from '../src/lib/exam/retention';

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
