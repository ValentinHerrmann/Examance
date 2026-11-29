import { describe, expect, it } from 'vitest';
import { needsPdfRender, pageCountOf } from '../src/lib/latex/drawnPages.svelte';

const bitmap = {} as ImageBitmap;
const page = (generation: number, scale = 2) => ({ bitmap, scale, generation });

// Regression (#357 review): a compile that drew nothing (a cache hit after an undo, a compile in Exact PDF mode) left older drawings and their page count over the newer PDF.
describe('needsPdfRender', () => {
  it('keeps a drawing of the same compile as the PDF', () => {
    expect(needsPdfRender(page(3), 3, 2)).toBe(false);
  });

  it('keeps a drawing newer than the shown PDF (the PDF of its compile is still coming)', () => {
    expect(needsPdfRender(page(4), 3, 2)).toBe(false);
  });

  it('renders from a cache-hit PDF newer than the drawing', () => {
    expect(needsPdfRender(page(3), 4, 2)).toBe(true);
  });

  it('renders from the PDF after a switch back from Exact PDF (compiles meanwhile drew nothing)', () => {
    expect(needsPdfRender(page(2), 7, 2)).toBe(true);
  });

  it('renders a page with no drawing or one too blurry for the zoom', () => {
    expect(needsPdfRender(undefined, 0, 2)).toBe(true);
    expect(needsPdfRender({ bitmap: null, scale: 2, generation: 3 }, 3, 2)).toBe(true);
    expect(needsPdfRender(page(3, 2), 3, 4)).toBe(true);
  });
});

describe('pageCountOf', () => {
  it('takes the drawing compile’s count while its PDF is not newer', () => {
    expect(pageCountOf({ count: 2, countGeneration: 5, drawnPages: 2 }, { generation: 4, pages: 1 })).toBe(2);
    expect(pageCountOf({ count: 2, countGeneration: 5, drawnPages: 2 }, { generation: 5, pages: 2 })).toBe(2);
  });

  it('drops the extra pages when an undo brings back a shorter PDF from the cache', () => {
    expect(pageCountOf({ count: 2, countGeneration: 5, drawnPages: 2 }, { generation: 6, pages: 1 })).toBe(1);
  });

  it('uses the PDF before anything was drawn', () => {
    expect(pageCountOf({ count: null, countGeneration: 0, drawnPages: 0 }, { generation: 0, pages: 3 })).toBe(3);
    expect(pageCountOf({ count: null, countGeneration: 0, drawnPages: 1 }, null)).toBe(1);
  });
});
