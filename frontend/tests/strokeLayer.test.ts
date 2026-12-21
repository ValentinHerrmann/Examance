import { describe, expect, it } from 'vitest';
import { markFontPx, parseStrokeLayer, strokeLines, TEXT_MARK_LINES, TEXT_MARK_SIZES, REMARK_MAX } from '../src/lib/grading/strokeGeometry';

const bytes = (v: unknown) => new TextEncoder().encode(JSON.stringify(v));

// Regression (#462): an agent-written or damaged layer is read once, checked, so no reader breaks on it.
describe('parseStrokeLayer', () => {
  it('drops strokes without points and keeps the rest', () => {
    const pen = { tool: 'pen', points: [{ x: 1, y: 1 }], color: '#000' };
    expect(parseStrokeLayer(bytes([{ tool: 'check', points: [] }, { tool: 'missing' }, null, pen]))).toEqual([pen]);
  });

  it('refuses a layer that is no list, so a save never overwrites it with nothing', () => {
    expect(() => parseStrokeLayer(bytes({ tool: 'pen' }))).toThrow();
  });
});

describe('text marks from an agent', () => {
  it('draw at most the teacher-input caps', () => {
    const long = Array.from({ length: 20 }, (_, i) => `line${i}`).join('\n');
    expect(strokeLines({ text: long })).toHaveLength(TEXT_MARK_LINES);
    expect(strokeLines({ text: 'x'.repeat(500), remark: true })[0]).toHaveLength(REMARK_MAX);
    expect(markFontPx({ fontPx: 5000 })).toBe(TEXT_MARK_SIZES.large);
    expect(markFontPx({ fontPx: Number.NaN })).toBe(TEXT_MARK_SIZES.normal);
    expect(markFontPx({ fontPx: 20 })).toBe(20);
  });
});
