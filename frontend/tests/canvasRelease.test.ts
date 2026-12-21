// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const getDocument = vi.fn();
vi.mock('#lib/pdf/pdfjs', () => ({ loadPdfjs: vi.fn(async () => ({ getDocument })) }));

import { releaseCanvas } from '../src/lib/utils/canvas';
import { openPdf, renderPdfPages } from '../src/lib/pdf/renderPages';

describe('releaseCanvas', () => {
  it('frees the pixels at once and ignores a missing canvas', () => {
    const canvas = document.createElement('canvas');
    canvas.width = 1190;
    canvas.height = 1684;
    releaseCanvas(canvas);
    expect([canvas.width, canvas.height]).toEqual([0, 0]);
    expect(() => releaseCanvas(undefined)).not.toThrow();
  });
});

// Regression: iPad Safari ended the tab once dropped canvases passed its canvas cap; thumbnails also rendered every page at once.
describe('renderPdfPages', () => {
  const created: HTMLCanvasElement[] = [];
  let rendering = 0;
  let maxRendering = 0;
  const cleanup = vi.fn();

  beforeEach(() => {
    created.length = 0;
    rendering = 0;
    maxRendering = 0;
    cleanup.mockClear();
    const make = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation((tag: string, opts?: ElementCreationOptions) => {
      const el = make(tag, opts);
      if (tag === 'canvas') created.push(el as HTMLCanvasElement);
      return el;
    });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,');
    const page = {
      getViewport: ({ scale }: { scale: number }) => ({ width: 595 * scale, height: 842 * scale }),
      getAnnotations: async () => [],
      cleanup,
      render: () => {
        rendering++;
        maxRendering = Math.max(maxRendering, rendering);
        return { promise: new Promise<void>((resolve) => setTimeout(() => { rendering--; resolve(); }, 1)) };
      },
    };
    getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: 3, getPage: async () => page }), destroy: async () => undefined });
  });

  afterEach(() => vi.restoreAllMocks());

  it('frees every page canvas and renders one page at a time', async () => {
    const pages = await renderPdfPages(new Uint8Array([1, 2, 3]));
    expect(pages).toHaveLength(3);
    expect(created).toHaveLength(3);
    for (const canvas of created) expect([canvas.width, canvas.height]).toEqual([0, 0]);
    expect(maxRendering).toBe(1);
  });

  // Regression (#469): the drawn-pages viewer parsed the whole PDF again for every page it rendered.
  it('openPdf parses the document once for its sizes and every page render, and frees it on close', async () => {
    const destroy = vi.fn(async () => undefined);
    getDocument.mockReturnValue({ ...getDocument(), destroy });
    getDocument.mockClear();
    const doc = await openPdf(new Uint8Array([1, 2, 3]));
    expect(doc.sizes).toEqual([{ width: 595, height: 842 }, { width: 595, height: 842 }, { width: 595, height: 842 }]);
    await doc.renderPage(1, 800);
    await doc.renderPage(3, 800);
    expect(getDocument).toHaveBeenCalledTimes(1);
    // The document stays open, so each rendered page must free pdf.js's cached operator list and images.
    expect(cleanup).toHaveBeenCalledTimes(2);
    expect(destroy).not.toHaveBeenCalled();
    doc.close();
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});

// Regression: a page without a 2D context is skipped by the MC re-read (null), and the pdf.js page is cleaned up on every path.
describe('renderScanPage', () => {
  afterEach(() => vi.restoreAllMocks());

  it('returns null without a 2D context and still cleans up the page', async () => {
    const { renderScanPage } = await import('../src/lib/grading/mcRerun');
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    const cleanup = vi.fn();
    const render = vi.fn();
    const page = { getViewport: ({ scale }: { scale: number }) => ({ width: 595 * scale, height: 842 * scale }), render, cleanup };
    const doc = { getPage: async () => page } as unknown as Parameters<typeof renderScanPage>[0];
    await expect(renderScanPage(doc, 1, 1)).resolves.toBeNull();
    expect(render).not.toHaveBeenCalled();
    expect(cleanup).toHaveBeenCalledTimes(1);
  });
});
