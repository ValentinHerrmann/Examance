import { describe, expect, it } from 'vitest';
import { isNewerCore, majorOf } from '#lib/utils/version';

describe('majorOf', () => {
  it('reads the major of plain, prefixed and preview versions', () => {
    expect(majorOf('1.4.0')).toBe(1);
    expect(majorOf('v2.0.1')).toBe(2);
    expect(majorOf('3.1.0-PR#12 [18.08.2026 | 14:32]')).toBe(3);
    expect(majorOf('dev')).toBeNull();
  });
});

describe('isNewerCore', () => {
  it('compares major.minor.patch numerically and ignores suffixes', () => {
    expect(isNewerCore('1.10.0', '1.9.3')).toBe(true);
    expect(isNewerCore('1.9.3', '1.10.0')).toBe(false);
    expect(isNewerCore('1.10.0-pr365', '1.10.0')).toBe(false);
  });
});
