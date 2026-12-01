import { describe, expect, it } from 'vitest';
import type { OmrPageTemplate, OmrScoreBoxRect } from '../src/lib/db/schema';
import { buildExerciseRegions } from '../src/lib/grading/exerciseRegions';
import { cropBands } from '../src/lib/grading/exerciseCrop';

const H = 842;
const box = (b: Omit<OmrScoreBoxRect, 'rect'>, top: number): OmrScoreBoxRect => ({ ...b, rect: [500, top - 15, 550, top] });
const page = (i: number, scoreBoxes: OmrScoreBoxRect[] = []): OmrPageTemplate => ({ pageIndex: i, pageWidthPt: 595, pageHeightPt: H, fiducials: [], bubbles: [], scoreBoxes });

// Page 1: exercise 1 (parts a, b); page 2: 1 b continues, then exercise 2 and the points table; page 3: writing page.
const pages = [
  page(0, [box({ box: 'task', position: 1 }, 700), box({ box: 'part', position: 1, part: 'a' }, 600), box({ box: 'part', position: 1, part: 'b' }, 300)]),
  page(1, [box({ box: 'task', position: 2 }, 500), box({ box: 'cell', position: 1 }, 150), box({ box: 'sum' }, 150)]),
  page(2),
];
const map = buildExerciseRegions(pages, { 1: ['ex-1'], 2: ['ex-2'] });

describe('cropBands (issue #236)', () => {
  it('shows a whole exercise across a page break with padding, and writing pages as writing space', () => {
    const bands = cropBands(map, { exerciseId: 'ex-1', partKey: null }, 3, 10)!;
    expect(bands[0]).toMatchObject({ kind: 'band', bottom: H });
    expect(bands[0].kind === 'band' && bands[0].top).toBeCloseTo(H - 700 - (4 / 25.4) * 72 - 10, 5);
    expect(bands[1].kind).toBe('band');
    expect(bands[1].kind === 'band' && bands[1].top).toBe(0);
    expect(bands[2]).toEqual({ kind: 'writing' });
  });

  it('hides pages without the exercise and counts extra scanned pages as writing space', () => {
    const bands = cropBands(map, { exerciseId: 'ex-2', partKey: null }, 4, 0)!;
    expect(bands.map((b) => b.kind)).toEqual(['hidden', 'band', 'writing', 'writing']);
  });

  it('crops a part to its own area', () => {
    const bands = cropBands(map, { exerciseId: 'ex-1', partKey: 'a' }, 3, 0)!;
    expect(bands.map((b) => b.kind)).toEqual(['band', 'hidden', 'writing']);
  });

  it('is null without an area (then whole pages show)', () => {
    expect(cropBands(buildExerciseRegions(pages, {}), { exerciseId: 'ex-1', partKey: null }, 3)).toBeNull();
  });
});
