import { describe, expect, it } from 'vitest';
import { inkBounds } from '../src/lib/pdf/renderPages';

/** A white RGBA image with the given pixels painted black. */
function image(width: number, height: number, ink: [number, number][] = []): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4).fill(255);
  for (const [x, y] of ink) data.set([0, 0, 0, 255], (y * width + x) * 4);
  return data;
}

describe('inkBounds (issue #237)', () => {
  it('finds the box around every dark pixel', () => {
    expect(inkBounds(image(10, 8, [[2, 1], [7, 5], [4, 3]]), 10, 8)).toEqual({ x: 2, y: 1, w: 6, h: 5 });
  });

  it('answers null for a blank or transparent page', () => {
    expect(inkBounds(image(5, 5), 5, 5)).toBeNull();
    expect(inkBounds(new Uint8ClampedArray(5 * 5 * 4), 5, 5)).toBeNull();
  });

  it('ignores near-white anti-aliasing', () => {
    const data = image(4, 4, [[1, 1]]);
    data.set([245, 245, 245, 255], (3 * 4 + 3) * 4);
    expect(inkBounds(data, 4, 4)).toEqual({ x: 1, y: 1, w: 1, h: 1 });
  });
});
