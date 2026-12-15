import { describe, expect, it } from 'vitest';
import { formatKey } from '../src/lib/latex/engine/format';

describe('formatKey (#470)', () => {
  it('names a new format when only the XeTeX build changes', async () => {
    const before = await formatKey('tl-2026', 'xetex-sum-a', 'assets', '\\documentclass{article}');
    expect(await formatKey('tl-2026', 'xetex-sum-a', 'assets', '\\documentclass{article}')).toBe(before);
    expect(await formatKey('tl-2026', 'xetex-sum-b', 'assets', '\\documentclass{article}')).not.toBe(before);
  });
});
