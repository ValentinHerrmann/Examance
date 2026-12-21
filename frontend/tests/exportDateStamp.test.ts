import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { exportDateStamp } from '../src/lib/export/zip';

describe('exportDateStamp', () => {
  const originalTz = process.env.TZ;

  beforeEach(() => {
    // Auckland is UTC+13 in December, so just after local midnight the UTC day is still the day before.
    process.env.TZ = 'Pacific/Auckland';
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    process.env.TZ = originalTz;
  });

  it('stamps the local day just after midnight, not the UTC day', () => {
    vi.setSystemTime(new Date('2026-12-21T11:30:00Z'));
    expect(exportDateStamp()).toBe('2026-12-22');
  });

  it('stamps the local day just before midnight', () => {
    expect(exportDateStamp(new Date('2026-12-22T10:59:00Z'))).toBe('2026-12-22');
  });
});
