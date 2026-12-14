import { describe, expect, it } from 'vitest';
import { bytesEqual } from './bytes';

describe('bytesEqual', () => {
  it('compares content and length', () => {
    expect(bytesEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true);
    expect(bytesEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false);
    expect(bytesEqual(new Uint8Array([1]), new Uint8Array([1, 2]))).toBe(false);
  });
  it('treats a missing side as equal only to a missing side', () => {
    expect(bytesEqual(undefined, undefined)).toBe(true);
    expect(bytesEqual(undefined, new Uint8Array())).toBe(false);
  });
});
