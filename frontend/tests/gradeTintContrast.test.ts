import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gradeTint } from '../src/lib/analytics/gradingKey';

const css = readFileSync(new URL('../src/app.css', import.meta.url), 'utf8');
/** Every token stands once in the light theme and, if it changes, once more in the dark theme below it. */
const token = (name: string, theme: 'light' | 'dark') => {
  const values = css.split(`--color-${name}: `).slice(1).map((rest) => rest.slice(0, 7));
  return (theme === 'light' ? values[0] : values.at(-1)) ?? '';
};

const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const luminance = (rgb: number[]) => rgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((sum, c, i) => sum + c * ([0.2126, 0.7152, 0.0722][i] ?? 0), 0);
const contrast = (a: number[], b: number[]) => {
  const [hi = 0, lo = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

describe('text on a grade tint', () => {
  // Mixing with `transparent` only lowers the alpha, so the fill is the grade colour at that share over the card.
  const share = Number.parseInt(gradeTint('red').split('red ')[1] ?? '', 10) / 100;

  it.each(['light', 'dark'] as const)('reaches 4.5:1 for all six grades (%s)', (theme) => {
    const card = channels(token('surface-raised', theme));
    for (let grade = 1; grade <= 6; grade++) {
      const fill = channels(token(`grade-${grade}`, theme)).map((c, i) => c * share + (card[i] ?? 0) * (1 - share));
      expect(contrast(fill, channels(token('content', theme))), `grade ${grade}`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
