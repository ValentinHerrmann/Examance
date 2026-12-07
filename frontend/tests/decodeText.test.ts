import { describe, expect, it } from 'vitest';
import { decodeText } from '#lib/utils/decodeText';

describe('decodeText', () => {
  it('reads UTF-8', () => {
    expect(decodeText(new TextEncoder().encode('Müller').buffer as ArrayBuffer)).toBe('Müller');
  });
  it('falls back to Windows-1252 for umlauts', () => {
    const bytes = new Uint8Array([0x4d, 0xfc, 0x6c, 0x6c, 0x65, 0x72]);
    expect(decodeText(bytes.buffer)).toBe('Müller');
  });
});
