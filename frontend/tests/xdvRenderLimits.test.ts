import { describe, expect, it, vi } from 'vitest';
import type { DrawContext } from '../src/lib/latex/engine/xdvRender/content';
import type { FontTree } from '../src/lib/latex/engine/xdvRender/fonts';
import { NotDrawable, parseDict, tokenize } from '../src/lib/latex/engine/xdvRender/pdfObjects';
import { MAX_CANVAS_SIDE, PageRenderer, type PreparedXdv } from '../src/lib/latex/engine/xdvRender/renderer';

describe('PDF tokens of drawn pages', () => {
  it('reads hex strings', () => {
    expect(tokenize('q <ab> Q')).toEqual(['q', '<ab>', 'Q']);
    expect(parseDict('<< /A <12> >>')).toEqual({ A: '<12>' });
  });

  it('shows a page with an unclosed hex string from the PDF', () => {
    expect(() => tokenize('q <ab')).toThrow(NotDrawable);
    expect(() => parseDict('<< /A <12')).toThrow(NotDrawable);
  });
});

describe('canvas size of drawn pages', () => {
  const create = vi.fn((_width: number, _height: number) => ({ ctx: { save() {}, restore() {} } as unknown as DrawContext, finish: () => 'image' }));
  const renderer = new PageRenderer({} as FontTree, async () => null as never, { create, path: () => ({}) as never });
  const prepared = (width: number, height: number) => ({ doc: { pages: [], fonts: new Map() }, scan: { sizes: [{ width, height }], forms: new Map(), coloursAtStart: [] } }) as unknown as PreparedXdv;

  it.each([
    ['a long side', MAX_CANVAS_SIDE + 1, 10, 1],
    ['a large area', 9000, 9000, 1],
    ['a large scale', 595, 842, 20],
  ])('shows a page with %s from the PDF without creating a canvas', async (_name, width, height, scale) => {
    create.mockClear();
    expect(await renderer.render(prepared(width, height), 0, scale)).toMatchObject({ drawable: false, reason: expect.stringContaining('page size') });
    expect(create).not.toHaveBeenCalled();
  });

  it('creates the canvas of an A4 page at 500 % on a 2x screen', async () => {
    create.mockClear();
    await renderer.render(prepared(595.28, 841.89), 0, 10);
    expect(create).toHaveBeenCalledWith(5953, 8419);
  });
});
