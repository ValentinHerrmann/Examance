import { describe, expect, it } from 'vitest';
import { clampToViewport } from '#lib/utils/floating';

describe('clampToViewport', () => {
  it('keeps a fitting panel where it is', () => expect(clampToViewport(100, 50, 400, 8)).toBe(100));
  it('pulls a panel back from the end', () => expect(clampToViewport(380, 50, 400, 8)).toBe(342));
  it('keeps the margin at the start', () => expect(clampToViewport(-20, 50, 400, 8)).toBe(8));
  it('shows the start of a panel wider than the viewport', () => expect(clampToViewport(100, 500, 400, 8)).toBe(8));
});
