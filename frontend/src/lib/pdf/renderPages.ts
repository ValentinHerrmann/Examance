/** PDF pages as images plus their link rects (issue #272: the Layout step's sample): small thumbnails of every page, one page at the width it is shown at, and pages cut down to their content (issue #237). */

import { releaseCanvas, renderPageToCanvas } from '#lib/utils/canvas';
import { loadPdfjs } from '#lib/pdf/pdfjs';
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist';

/** The annotation fields read here; pdf.js types annotations loosely. */
type LinkAnnotation = { subtype?: string; unsafeUrl?: string; url?: string; rect: number[] };

const MM_PER_PT = 25.4 / 72;
/** Largest bitmap width of one page, to bound memory on large screens. */
const MAX_WIDTH_PX = 2400;

export interface RenderedPage {
  widthMm: number;
  heightMm: number;
  /** PNG data URL (img-src allows data:). */
  url: string;
  /** Link annotations, top-left origin, in millimetres. */
  links: { uri: string; x: number; y: number; w: number; h: number }[];
}

/** Runs *work* on the opened document; pdf.js gets a copy, so the bytes stay usable. */
async function withDocument<T>(bytes: Uint8Array, work: (doc: PDFDocumentProxy) => Promise<T>): Promise<T> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  try {
    return await work(await task.promise);
  } finally {
    void task.destroy();
  }
}

async function pageToCanvas(page: PDFPageProxy, scale: number): Promise<HTMLCanvasElement> {
  return renderPageToCanvas(page, page.getViewport({ scale }), true);
}

async function pageToUrl(page: PDFPageProxy, scale: number): Promise<string> {
  const canvas = await pageToCanvas(page, scale);
  const url = canvas.toDataURL('image/png');
  releaseCanvas(canvas);
  return url;
}

/** Every page as a thumbnail at *pxPerMm* (times the device pixel ratio), with its size and links; with *only* (0-based indices) just those pages, the others left as holes so indices still match. */
export function renderPdfPages(bytes: Uint8Array, pxPerMm = 1.5, only?: ReadonlySet<number>): Promise<RenderedPage[]> {
  const scale = pxPerMm * MM_PER_PT * (globalThis.devicePixelRatio || 1);
  return withDocument(bytes, async (doc) => {
    const pages: RenderedPage[] = [];
    // One page at a time: in parallel every page's canvas is alive at once, too much for an iPad tab on a long scan.
    for (let n = 1; n <= doc.numPages; n++) {
      if (!only || only.has(n - 1)) pages[n - 1] = await thumbnailOf(doc, n, scale); // NOSONAR: sequential on purpose, to bound memory
    }
    return pages;
  });
}

/** One page's size, links and thumbnail. */
async function thumbnailOf(doc: PDFDocumentProxy, n: number, scale: number): Promise<RenderedPage> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const [annotations, url] = await Promise.all([page.getAnnotations() as Promise<LinkAnnotation[]>, pageToUrl(page, scale)]);
  const links = annotations
    .filter((a) => a.subtype === 'Link' && (a.unsafeUrl ?? a.url))
    .map((a) => {
      const [x0, y0, x1, y1] = a.rect;
      return { uri: String(a.unsafeUrl ?? a.url), x: x0! * MM_PER_PT, y: (base.height - y1!) * MM_PER_PT, w: (x1! - x0!) * MM_PER_PT, h: (y1! - y0!) * MM_PER_PT };
    });
  return { widthMm: base.width * MM_PER_PT, heightMm: base.height * MM_PER_PT, url, links };
}

/** Page *n* (1-based) of an open document rendered *widthPx* device pixels wide, so it stays sharp where it is shown. */
async function pageUrlAt(doc: PDFDocumentProxy, n: number, widthPx: number): Promise<string> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  try {
    return await pageToUrl(page, Math.min(widthPx, MAX_WIDTH_PX) / base.width);
  } finally {
    // An open document would otherwise keep every rendered page's operator list and images.
    page.cleanup();
  }
}

/** Page *n* (1-based) rendered *widthPx* device pixels wide. */
export function renderPdfPage(bytes: Uint8Array, n: number, widthPx: number): Promise<string> {
  return withDocument(bytes, (doc) => pageUrlAt(doc, n, widthPx));
}

/** A document parsed once for many page renders (drawn pages, issues #352, #469). */
export interface OpenPdf {
  /** Every page's size in points. */
  sizes: { width: number; height: number }[];
  /** Page *n* (1-based) as `renderPdfPage` renders it. */
  renderPage(n: number, widthPx: number): Promise<string>;
  /** Frees pdf.js's copy; a render still running then fails. */
  close(): void;
}

/** Opens *bytes* once; the caller closes it. pdf.js gets a copy, so the bytes stay usable. */
export async function openPdf(bytes: Uint8Array): Promise<OpenPdf> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  try {
    const doc = await task.promise;
    const sizes = await Promise.all(
      Array.from({ length: doc.numPages }, async (_, i) => {
        const v = (await doc.getPage(i + 1)).getViewport({ scale: 1 });
        return { width: v.width as number, height: v.height as number };
      }),
    );
    return { sizes, renderPage: (n, widthPx) => pageUrlAt(doc, n, widthPx), close: () => void task.destroy() };
  } catch (err) {
    void task.destroy();
    throw err;
  }
}

export interface InkBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Whether pixel *i* is ink: transparent or near-white is paper, so anti-aliasing fringes stay inside the padding. */
function isInk(data: Uint8ClampedArray, i: number): boolean {
  return data[i + 3]! >= 16 && Math.min(data[i]!, data[i + 1]!, data[i + 2]!) < 240;
}

/** First and last ink column of row *y*, or null for a blank row. */
function inkSpan(data: Uint8ClampedArray, width: number, y: number): [number, number] | null {
  let first = 0;
  while (first < width && !isInk(data, (y * width + first) * 4)) first++;
  if (first === width) return null;
  let last = width - 1;
  while (!isInk(data, (y * width + last) * 4)) last--;
  return [first, last];
}

/** The smallest box holding every non-white pixel of RGBA *data* (*width* × *height*), or null for a blank page. */
export function inkBounds(data: Uint8ClampedArray, width: number, height: number): InkBox | null {
  let top = -1, bottom = -1, left = width, right = -1;
  for (let y = 0; y < height; y++) {
    const span = inkSpan(data, width, y);
    if (!span) continue;
    if (top < 0) top = y;
    bottom = y;
    left = Math.min(left, span[0]);
    right = Math.max(right, span[1]);
  }
  return top < 0 ? null : { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
}

/** Row bands [from, to) of rows *top*..*bottom* to keep: blank runs longer than *maxGap* rows shrink to *keep* rows (answer space the solution leaves empty). */
export function keptBands(blank: readonly boolean[], top: number, bottom: number, maxGap: number, keep: number): [number, number][] {
  const bands: [number, number][] = [];
  let start = top;
  let y = top;
  while (y <= bottom) {
    if (!blank[y]) {
      y++;
      continue;
    }
    let end = y;
    while (end <= bottom && blank[end]) end++;
    if (end - y > maxGap) {
      bands.push([start, y + keep]);
      start = end - keep;
    }
    y = end;
  }
  bands.push([start, bottom + 1]);
  return bands;
}

/** Every page *widthPx* device pixels wide, cut down to its content plus *padMm*, with long empty stretches shortened (the grading view's sample solution, issue #237); blank pages are left out. */
export function renderPdfContent(bytes: Uint8Array, widthPx: number, padMm = 2): Promise<string[]> {
  return withDocument(bytes, async (doc) => {
    const urls: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const scale = Math.min(widthPx, MAX_WIDTH_PX) / page.getViewport({ scale: 1 }).width;
      const canvas = await pageToCanvas(page, scale);
      const url = contentOf(canvas, scale / MM_PER_PT, padMm);
      releaseCanvas(canvas);
      if (url) urls.push(url);
    }
    return urls;
  });
}

/** The canvas cut to its ink, gaps over 12 mm shortened to 6 mm; null for a blank page. */
function contentOf(canvas: HTMLCanvasElement, pxPerMm: number, padMm: number): string | null {
  const { width, height } = canvas;
  const data = canvas.getContext('2d')!.getImageData(0, 0, width, height).data;
  const box = inkBounds(data, width, height);
  if (!box) return null;
  const pad = Math.round(padMm * pxPerMm);
  const x = Math.max(0, box.x - pad);
  const w = Math.min(width, box.x + box.w + pad) - x;
  const blank = Array.from({ length: height }, (_, y) => inkSpan(data, width, y) === null);
  const bands = keptBands(blank, box.y, box.y + box.h - 1, Math.round(12 * pxPerMm), Math.round(3 * pxPerMm));
  const h = bands.reduce((sum, [from, to]) => sum + to - from, 0) + 2 * pad;
  const out = document.createElement('canvas');
  out.width = w;
  out.height = h;
  const ctx = out.getContext('2d')!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  let at = pad;
  for (const [from, to] of bands) {
    ctx.drawImage(canvas, x, from, w, to - from, 0, at, w, to - from);
    at += to - from;
  }
  const url = out.toDataURL('image/png');
  releaseCanvas(out);
  return url;
}
