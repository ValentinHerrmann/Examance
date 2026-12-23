/** Drawn pages (issue #352): renders a page of the XDV TeX has written so far, or says it cannot be drawn exactly (the pane then shows that page of the real PDF). */
import type { DrawContext } from './content';
import { drawPage, glyphsOf, scanDocument, type DocumentScan, type PageSize } from './draw';
import { FontStore, type FontTree, type OutlineSource, type PathLike } from './fonts';
import { NotDrawable } from './pdfObjects';
import { parseXdv, type ParsedXdv } from './xdv';

/** Longest side and largest area of a drawn page's canvas in pixels; a larger page is shown from the PDF (A4 at 500 % on a 2x screen still fits). */
export const MAX_CANVAS_SIDE = 16384;
export const MAX_CANVAS_AREA = 64 * 2 ** 20;

/** The canvas size of a page at *scale*; throws NotDrawable above the limits. */
function canvasSize(size: PageSize, scale: number): [number, number] {
  const width = Math.ceil(size.width * scale);
  const height = Math.ceil(size.height * scale);
  if (Math.max(width, height) > MAX_CANVAS_SIDE || width * height > MAX_CANVAS_AREA) throw new NotDrawable(`page size ${width}x${height}`);
  return [width, height];
}

/** A canvas of the host: OffscreenCanvas in the worker, @napi-rs/canvas under Node. */
export interface CanvasHost<B> {
  create(width: number, height: number): { ctx: DrawContext; finish(): B };
  path(): PathLike;
}

/** A parsed XDV with its scan (`PageRenderer.prepare`). */
export interface PreparedXdv {
  doc: ParsedXdv;
  scan: DocumentScan;
}

export type RenderedPage<B> = { drawable: true; image: B; size: PageSize } | { drawable: false; reason: string; size: PageSize };

export class PageRenderer<B> {
  readonly fonts: FontStore;
  private readonly host: CanvasHost<B>;

  constructor(tree: FontTree, outline: OutlineSource, host: CanvasHost<B>) {
    this.host = host;
    this.fonts = new FontStore(tree, outline, () => host.path());
  }

  /** Parses the XDV, loading the TFM metrics it needs first. */
  async parse(xdv: Uint8Array): Promise<ParsedXdv> {
    let doc = parseXdv(xdv, this.fonts.charWidth);
    if (doc.missingWidths.size) {
      await this.fonts.loadMetrics(doc.missingWidths);
      doc = parseXdv(xdv, this.fonts.charWidth);
    }
    return doc;
  }

  /** Parses and scans the XDV once; every page it holds then renders from the result (`render`). */
  async prepare(xdv: Uint8Array): Promise<PreparedXdv> {
    const doc = await this.parse(xdv);
    return { doc, scan: scanDocument(doc) };
  }

  /** Page `number` of a prepared XDV at `scale` device pixels per bp. */
  async render({ doc, scan }: PreparedXdv, number: number, scale: number): Promise<RenderedPage<B>> {
    const size = scan.sizes[number] ?? { width: 595.276, height: 841.89 };
    try {
      const [width, height] = canvasSize(size, scale);
      for (const { font, glyph } of glyphsOf(doc, scan, number)) {
        const f = doc.fonts.get(font);
        if (!f || !(await this.fonts.prepare(f, glyph))) throw new NotDrawable(`glyph ${glyph} of ${f?.kind === 'tfm' ? f.name : (f?.path ?? font)}`); // NOSONAR: glyphs load one by one from one font instance
      }
      const canvas = this.host.create(width, height);
      drawPage(canvas.ctx, doc, scan, number, this.fonts, scale);
      return { drawable: true, image: canvas.finish(), size };
    } catch (err) {
      if (err instanceof NotDrawable) return { drawable: false, reason: err.message, size };
      throw err;
    }
  }
}
