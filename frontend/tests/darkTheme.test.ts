import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/app.css', 'utf8');
const dark = css.slice(css.indexOf(':root[data-theme="dark"] {')).split('\n}')[0];
const colour = (name: string) => new RegExp(`--color-${name}: (#[0-9a-f]{6});`).exec(dark)?.[1] ?? '';
const channels = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** WCAG relative luminance contrast. */
function contrast(a: string, b: string): number {
  const luminance = (hex: string) => {
    const [r, g, bl] = channels(hex).map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

describe('dark theme', () => {
  it.each(['surface-base', 'surface-raised', 'surface-sunken', 'surface-inset', 'surface-track', 'surface-viewer', 'surface-nav', 'surface-bar', 'table-head', 'stat-strip', 'control', 'control-line', 'line', 'line-strong', 'content', 'muted', 'navbar'])(
    '%s carries only a hint of blue',
    (name) => {
      const c = channels(colour(name));
      expect(Math.max(...c) - Math.min(...c)).toBeLessThanOrEqual(14);
    },
  );

  it.each(['surface-base', 'surface-raised', 'surface-sunken', 'surface-inset', 'surface-nav', 'table-head', 'stat-strip', 'control', 'highlight'])('muted text and links stay readable on %s', (surface) => {
    expect(contrast(colour('muted'), colour(surface))).toBeGreaterThanOrEqual(4.5);
    expect(contrast(colour('accent'), colour(surface))).toBeGreaterThanOrEqual(4.5);
  });

  it('starts on the page colour, so nothing flashes', () => {
    expect(readFileSync('src/app.html', 'utf8')).toContain(`html[data-theme="dark"] { background: ${colour('surface-base')}; }`);
  });
});
