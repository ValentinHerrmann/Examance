import { describe, expect, it } from 'vitest';
import { applyXor, combineXor, encodeXor, PAGE } from '#lib/latex/engine/pageDelta';

const WORDS = PAGE >> 2;
const page = (set: Record<number, number>) => {
  const w = new Int32Array(WORDS);
  for (const [i, v] of Object.entries(set)) w[Number(i)] = v;
  return w;
};

describe('page XOR deltas', () => {
  it('restores a page from its delta against the previous one', () => {
    const prev = page({ 3: 7, 100: 1 });
    const next = page({ 3: 9, 500: 4 });
    const delta = encodeXor(next, 0, prev);
    const back = prev.slice();
    applyXor(back, 0, delta);
    expect(back).toEqual(next);
  });

  it('combines two deltas into one', () => {
    const a = page({ 1: 5 });
    const b = page({ 1: 6, 2: 8 });
    const c = page({ 2: 1 });
    const merged = combineXor(encodeXor(b, 0, a), encodeXor(c, 0, b));
    const back = a.slice();
    applyXor(back, 0, merged);
    expect(back).toEqual(c);
  });

  it('sends scattered changes as one full-page run', () => {
    const scattered = new Int32Array(WORDS);
    for (let i = 0; i < WORDS; i += 2) scattered[i] = 1;
    const delta = encodeXor(scattered, 0, null);
    expect(delta[0]).toBe(0);
    expect(delta[1]).toBe(WORDS);
  });
});
