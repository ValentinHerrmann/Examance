/** The connector's ink check (issue #361): handwriting on the rendered scan versus the agent's new marks. */
import { describe, expect, it } from 'vitest';
import { INK_SCALE, inkMap, inkWarnings, isInk, writingNear } from '../bridge/ink';
import { marksToStrokes, pagePixels } from '../bridge/marks';
import type { PageLayout } from '../bridge/layout';

const a4 = pagePixels(595.28, 841.89);
const width = Math.round(a4.width * INK_SCALE);
const height = Math.round(a4.height * INK_SCALE);
const layout: PageLayout = { fields: [], printed: [], obstacles: [] };
let n = 0;
const nextId = () => `m${++n}`;

/** A white page with filled rects of one colour, in ink-map pixels. */
function page(rects: { x: number; y: number; w: number; h: number; rgb: [number, number, number] }[]) {
  const rgba = new Uint8Array(width * height * 4).fill(255);
  for (const r of rects)
    for (let y = r.y; y < r.y + r.h; y++)
      for (let x = r.x; x < r.x + r.w; x++) rgba.set([...r.rgb, 255], 4 * (y * width + x));
  return { width, height, rgba };
}

// Blue writing at 30–40 % of the width, 30–32 % of the height; a printed rule across the page at 40 %.
const writing = { x: Math.round(0.3 * width), y: Math.round(0.3 * height), w: Math.round(0.1 * width), h: Math.round(0.02 * height), rgb: [30, 60, 200] as [number, number, number] };
const rule = { x: Math.round(0.05 * width), y: Math.round(0.4 * height), w: Math.round(0.9 * width), h: 2, rgb: [0, 0, 0] as [number, number, number] };
const maps = new Map([[1, inkMap(page([writing, rule]), [])]]);

describe('ink check of agent marks', () => {
  it('counts pen and pencil as ink, not paper or the grey of answer boxes', () => {
    expect(isInk(30, 60, 200)).toBe(true);
    expect(isInk(120, 120, 120)).toBe(true);
    expect(isInk(217, 217, 217)).toBe(false);
    expect(isInk(255, 255, 255)).toBe(false);
  });

  it('warns about a stamp on the writing and suggests clear paper nearby', () => {
    const [warning] = inkWarnings(marksToStrokes([{ tool: 'check_full', page: 1, x: 0.35, y: 0.31 }], [a4], { exerciseId: 'e1' }, nextId), [a4], maps, layout);
    expect(warning).toMatchObject({ mark_index: 0, overlaps: 'writing' });
    const spot = warning.suggestion as { x: number; y: number };
    expect(inkWarnings(marksToStrokes([{ tool: 'check_full', page: 1, ...spot }], [a4], { exerciseId: 'e1' }, nextId), [a4], maps, layout)).toEqual([]);
  });

  it('leaves marks on clear paper and on printed rules alone', () => {
    const marks = marksToStrokes(
      [
        { tool: 'check_full', page: 1, x: 0.6, y: 0.31 },
        { tool: 'line', page: 1, points: [{ x: 0.2, y: 0.4 }, { x: 0.5, y: 0.4 }] },
      ],
      [a4],
      { exerciseId: 'e1' },
      nextId,
    );
    expect(inkWarnings(marks, [a4], maps, layout)).toEqual([]);
  });

  it('moves an underline through the writing below it, never above', () => {
    const [warning] = inkWarnings(marksToStrokes([{ tool: 'line', page: 1, points: [{ x: 0.3, y: 0.31 }, { x: 0.4, y: 0.31 }] }], [a4], { exerciseId: 'e1' }, nextId), [a4], maps, layout);
    const { points } = warning.suggestion as { points: { x: number; y: number }[] };
    expect(points[0].y).toBeGreaterThan(0.32);
  });

  it('keeps an underline just below the writing', () => {
    const below = (writing.y + writing.h) / height + 1 / 297;
    expect(inkWarnings(marksToStrokes([{ tool: 'line', page: 1, points: [{ x: 0.3, y: below }, { x: 0.4, y: below }] }], [a4], { exerciseId: 'e1' }, nextId), [a4], maps, layout)).toEqual([]);
  });

  it('aligns the printed text to the scan before clearing it', () => {
    // The layout places a printed line where the scan shows it 10 px (about 2.4 mm) further right and down.
    const text = { x: 110, y: 110, w: 40, h: 8, rgb: [0, 0, 0] as [number, number, number] };
    const map = inkMap(page([text]), [{ left: 100, right: 140, top: 100, bottom: 108 }]);
    expect(map.sum.at(-1)).toBe(0);
  });

  it('finds writing near a mark outside the answer fields', () => {
    const [obe] = marksToStrokes([{ tool: 'text', page: 1, x: 0.42, y: 0.315, text: 'OBE' }], [a4], { exerciseId: 'e1' }, nextId);
    const [far] = marksToStrokes([{ tool: 'text', page: 1, x: 0.8, y: 0.7, text: 'OBE' }], [a4], { exerciseId: 'e1' }, nextId);
    expect(writingNear(maps.get(1)!, obe, 6)).toBe(true);
    expect(writingNear(maps.get(1)!, far, 6)).toBe(false);
  });
});
