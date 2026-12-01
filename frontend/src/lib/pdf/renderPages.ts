/** PDF pages as images plus their link rects (issue #272: the Layout step's sample): small thumbnails of every page, one page at the width it is shown at, and pages cut down to their content (issue #237). */

import { loadPdfjs } from '#lib/pdf/pdfjs';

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
async function withDocument<T>(bytes: Uint8Array, work: (doc: any) => Promise<T>): Promise<T> {
  const pdfjs = await loadPdfjs();
  const task = pdfjs.getDocument({ data: bytes.slice() });
  try {
    return await work(await task.promise);
  } finally {
    void task.destroy();
  }
}

async function pageToCanvas(page: any, scale: number): Promise<HTMLCanvasElement> {
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(viewport.width);
  canvas.height = Math.ceil(viewport.height);
  await page.render({ canvasContext: canvas.getContext('2d')!, canvas, viewport } as any).promise;
  return canvas;
}

async function pageToUrl(page: any, scale: number): Promise<string> {
  return (await pageToCanvas(page, scale)).toDataURL('image/png');
}

/** Every page as a thumbnail at *pxPerMm* (times the device pixel ratio), with its size and links. */
export function renderPdfPages(bytes: Uint8Array, pxPerMm = 1.5): Promise<RenderedPage[]> {
  const scale = pxPerMm * MM_PER_PT * (globalThis.devicePixelRatio || 1);
  return withDocument(bytes, (doc) => Promise.all(Array.from({ length: doc.numPages }, (_, i) => thumbnailOf(doc, i + 1, scale))));
}

/** One page's size, links and thumbnail. */
async function thumbnailOf(doc: any, n: number, scale: number): Promise<RenderedPage> {
  const page = await doc.getPage(n);
  const base = page.getViewport({ scale: 1 });
  const [annotations, url] = await Promise.all([page.getAnnotations() as Promise<any[]>, pageToUrl(page, scale)]);
  const links = annotations
    .filter((a) => a.subtype === 'Link' && (a.unsafeUrl ?? a.url))
    .map((a) => {
      const [x0, y0, x1, y1] = a.rect as number[];
      return { uri: String(a.unsafeUrl ?? a.url), x: x0! * MM_PER_PT, y: (base.height - y1!) * MM_PER_PT, w: (x1! - x0!) * MM_PER_PT, h: (y1! - y0!) * MM_PER_PT };
    });
  return { widthMm: base.width * MM_PER_PT, heightMm: base.height * MM_PER_PT, url, links };
}

/** Page *n* (1-based) rendered *widthPx* device pixels wide, so it stays sharp where it is shown. */
export function renderPdfPage(bytes: Uint8Array, n: number, widthPx: number): Promise<string> {
  return withDocument(bytes, async (doc) => {
    const page = await doc.getPage(n);
    const base = page.getViewport({ scale: 1 });
    return pageToUrl(page, Math.min(widthPx, MAX_WIDTH_PX) / base.width);
  });
}

/** Every page's size in points, without rendering (drawn pages fill in the pages they could not draw, issue #352). */
export function pdfPageSizes(bytes: Uint8Array): Promise<{ width: number; height: number }[]> {
  return withDocument(bytes, (doc) =>
    Promise.all(
      Array.from({ length: doc.numPages }, async (_, i) => {
        const v = (await doc.getPage(i + 1)).getViewport({ scale: 1 });
        return { width: v.width as number, height: v.height as number };
      }),
    ),
  );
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

/** Every page *widthPx* device pixels wide, cut down to its content plus *padMm* (the grading view's sample solution, issue #237); blank pages are left out. */
export function renderPdfContent(bytes: Uint8Array, widthPx: number, padMm = 4): Promise<string[]> {
  return withDocument(bytes, async (doc) => {
    const urls: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(widthPx, MAX_WIDTH_PX) / base.width;
      const canvas = await pageToCanvas(page, scale);
      const box = inkBounds(canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
      if (!box) continue;
      const pad = Math.round((padMm / MM_PER_PT) * scale);
      const x = Math.max(0, box.x - pad), y = Math.max(0, box.y - pad);
      const w = Math.min(canvas.width, box.x + box.w + pad) - x, h = Math.min(canvas.height, box.y + box.h + pad) - y;
      const out = document.createElement('canvas');
      out.width = w;
      out.height = h;
      const ctx = out.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(canvas, x, y, w, h, 0, 0, w, h);
      urls.push(out.toDataURL('image/png'));
    }
    return urls;
  });
}
