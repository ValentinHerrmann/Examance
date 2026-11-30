/** The app's stroke renderer drawing into a PDF page (issue #361): a `StrokeContext` that turns canvas paths and text into pdf-lib vector drawing, so the connector's preview shows marks exactly as `drawStrokes` shapes them. */
import { degrees, LineCapStyle, rgb, StandardFonts, type PDFDocument, type PDFFont, type PDFPage } from 'pdf-lib';
import { drawStrokes, type StrokeContext } from '#lib/grading/strokeRenderer';
import { TEXT_MARK_FONT } from '#lib/grading/strokeGeometry';
import type { VectorStroke } from '#lib/grading/gradingStore';
import { enlargedPageFactor } from '#lib/scan/scanViewport';
import type { FracRect } from './layout';

type Point = { x: number; y: number };

/** Maps the page's stroke pixels (rotated view at pdf.js scale 2, A3 drawn as A4) to its PDF user space. */
export function viewMapping(page: PDFPage): { toUser: (p: Point) => Point; scale: number; rotation: number; view: { width: number; height: number } } {
  const box = page.getCropBox();
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  const turned = rotation === 90 || rotation === 270;
  const view = { width: turned ? box.height : box.width, height: turned ? box.width : box.height };
  const scale = 2 * enlargedPageFactor(view.width, view.height);
  const toUser = (p: Point): Point => {
    const vx = p.x / scale;
    const vy = p.y / scale;
    switch (rotation) {
      case 90:
        return { x: box.x + vy, y: box.y + vx };
      case 180:
        return { x: box.x + box.width - vx, y: box.y + vy };
      case 270:
        return { x: box.x + box.width - vy, y: box.y + box.height - vx };
      default:
        return { x: box.x + vx, y: box.y + box.height - vy };
    }
  };
  return { toUser, scale, rotation, view };
}

function colorOf(css: string) {
  const hex = /^#([0-9a-f]{6})$/i.exec(css)?.[1] ?? 'ef4444';
  const n = Number.parseInt(hex, 16);
  return rgb(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}

/** A canvas-shaped writer onto one PDF page; only what `drawStrokes` uses. */
class PdfStrokeContext implements StrokeContext {
  strokeStyle = '#ef4444';
  fillStyle = '#ef4444';
  lineWidth = 4;
  lineCap: CanvasLineCap = 'round';
  lineJoin: CanvasLineJoin = 'round';
  font = '10px sans-serif';
  textAlign: CanvasTextAlign = 'left';
  private dash: number[] = [];
  private paths: Point[][] = [];

  constructor(
    private readonly page: PDFPage,
    private readonly map: ReturnType<typeof viewMapping>,
    private readonly fonts: { sans: PDFFont; serif: PDFFont; hand: PDFFont },
  ) {}

  beginPath() {
    this.paths = [];
  }
  moveTo(x: number, y: number) {
    this.paths.push([{ x, y }]);
  }
  lineTo(x: number, y: number) {
    const path = this.paths.at(-1);
    if (path) path.push({ x, y });
    else this.paths.push([{ x, y }]);
  }
  setLineDash(segments: number[]) {
    this.dash = [...segments];
  }
  stroke() {
    const thickness = this.lineWidth / this.map.scale;
    const dashArray = this.dash.length ? this.dash.map((d) => d / this.map.scale) : undefined;
    for (const path of this.paths) {
      const pts = path.length === 1 ? [path[0], path[0]] : path;
      for (let i = 1; i < pts.length; i++) {
        this.page.drawLine({ start: this.map.toUser(pts[i - 1]), end: this.map.toUser(pts[i]), thickness, color: colorOf(this.strokeStyle), lineCap: LineCapStyle.Round, dashArray });
      }
    }
  }
  fillText(text: string, x: number, y: number) {
    const px = Number.parseFloat(this.font.split(' ').find((part) => part.endsWith('px')) ?? '10');
    let font = this.fonts.sans;
    if (this.font.includes(TEXT_MARK_FONT.face)) font = this.fonts.hand;
    else if (/\bserif/.test(this.font.replace('sans-serif', ''))) font = this.fonts.serif;
    // Standard fonts know WinAnsi only; anything else shows as "?" here (the app itself draws every character).
    const known = new Set(font.getCharacterSet());
    const safe = [...text].map((c) => (known.has(c.codePointAt(0) ?? 0) ? c : '?')).join('');
    const start = this.textAlign === 'right' || this.textAlign === 'end' ? x - font.widthOfTextAtSize(safe, px) : x;
    this.page.drawText(safe, { ...this.map.toUser({ x: start, y }), size: px / this.map.scale, font, color: colorOf(this.fillStyle), rotate: degrees(this.map.rotation) });
  }
}

/** Draws the strokes of the scan's page `pageNumber` onto `page` (a copy of it) with the app's renderer. */
export async function drawStrokesOnPdf(doc: PDFDocument, page: PDFPage, strokes: VectorStroke[], pageNumber: number): Promise<void> {
  // The handwriting of text marks stands in as Helvetica Oblique: the preview checks where marks sit, not their look.
  const fonts = { sans: await doc.embedFont(StandardFonts.HelveticaBold), serif: await doc.embedFont(StandardFonts.TimesRomanBoldItalic), hand: await doc.embedFont(StandardFonts.HelveticaOblique) };
  drawStrokes(new PdfStrokeContext(page, viewMapping(page), fonts), strokes, pageNumber);
}

/** Crops the page to `region` (page fractions of the upright view). */
export function cropToRegion(page: PDFPage, region: FracRect): void {
  const map = viewMapping(page);
  const corners = [
    { x: region.left, y: region.top },
    { x: region.right, y: region.bottom },
  ].map((f) => map.toUser({ x: f.x * map.view.width * map.scale, y: f.y * map.view.height * map.scale }));
  const x = Math.min(corners[0].x, corners[1].x);
  const y = Math.min(corners[0].y, corners[1].y);
  const width = Math.abs(corners[0].x - corners[1].x);
  const height = Math.abs(corners[0].y - corners[1].y);
  page.setMediaBox(x, y, width, height);
  page.setCropBox(x, y, width, height);
}
