/** Chart export as SVG, PDF and PNG. `var(--color-*)` tokens mean nothing outside the app's stylesheet, so each is swapped for a literal light-palette colour. The PDF redraws only `line`, `rect`, `path` and `text` (`svgToPdf`): a new element type in `ColumnChart` must be added there too; unknown elements throw rather than silently vanishing. */

import type { PDFDocument as PdfDoc, PDFFont } from 'pdf-lib';
import { lowMemoryDevice } from '#lib/hardware/detect';
import { releaseCanvas } from '#lib/utils/canvas';

/** Token name (without `--color-`) → literal colour. */
export type ChartPalette = Record<string, string>;

// Neutral greys, not the app's blue-tinted slate: over a dark viewer background (a transparent PNG in an image viewer) slate text reads as blue. Grades 2–5 darkened from the app's on-screen shades so every mark keeps at least 3:1 contrast on white.
export const CHART_PALETTE: ChartPalette = {
  line: '#d4d4d4',
  'line-strong': '#a3a3a3',
  content: '#171717',
  muted: '#525252',
  subtle: '#737373',
  'surface-raised': '#ffffff', // fill of hollow marks (median diamond); exports target light pages
  primary: '#3779b4', // bars without a grade colour (global analysis); the app's light primary, 4.6:1 on white
  'grade-1': '#15803d',
  'grade-2': '#16a34a',
  'grade-3': '#ca8a04',
  'grade-4': '#ea580c',
  'grade-5': '#dc2626',
  'grade-6': '#b91c1c',
};

/** PNG target: the largest size that fits a Full HD screen, at four times its resolution per side. */
export const PNG_FIT = { width: 7680, height: 4320 };
/** A 4K projector (UHD): exports that fill a screen rather than a print. */
export const PNG_4K = { width: 3840, height: 2160 };

/** Default PNG target: 8K is beyond the iPad canvas cap, so low-memory devices get 4K. */
export function defaultPngFit(): { width: number; height: number } {
  return lowMemoryDevice() ? PNG_4K : PNG_FIT;
}

const FONT_STACK = "Helvetica, Arial, 'Segoe UI', system-ui, sans-serif";
const SVG_NS = 'http://www.w3.org/2000/svg';

/** Replace every `var(--color-x)` with its palette value; throws on an unknown token so no unresolvable `var()` leaks into an export. */
export function applyPalette(markup: string, palette: ChartPalette = CHART_PALETTE): string {
  return markup.replace(/var\(--color-([\w-]+)\)/g, (_, token: string) => {
    const value = palette[token];
    if (!value) throw new Error(`chartExport: no colour for token --color-${token}`);
    return value;
  });
}

/** Drawing size from the viewBox. */
function viewBoxSize(svg: Element): { width: number; height: number } {
  const [, , w, h] = (svg.getAttribute('viewBox') ?? '').split(/[\s,]+/).map(Number);
  if (!(w > 0 && h > 0)) throw new Error('chartExport: chart has no viewBox');
  return { width: w, height: h };
}

/** A self-contained, transparent SVG document of `svg` with literal colours. */
export function serializeChartSvg(svg: SVGSVGElement, title: string): string {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const { width, height } = viewBoxSize(clone);
  clone.setAttribute('xmlns', SVG_NS);
  clone.removeAttribute('role');
  clone.setAttribute('width', String(width));
  clone.setAttribute('height', String(height));
  clone.setAttribute('font-family', FONT_STACK);
  const titleEl = document.createElementNS(SVG_NS, 'title');
  titleEl.textContent = title;
  clone.insertBefore(titleEl, clone.firstChild);
  const markup = new XMLSerializer().serializeToString(clone);
  return `<?xml version="1.0" encoding="UTF-8"?>\n${applyPalette(markup)}`;
}

/** Rasterise a serialised chart to a PNG as large as fits *fit*, aspect kept (transparent unless the drawing paints a background). */
export async function svgToPng(markup: string, fit: { width: number; height: number } = defaultPngFit()): Promise<Blob> {
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  const { width, height } = viewBoxSize(doc.documentElement);
  const scale = Math.min(fit.width / width, fit.height / height);
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml;charset=utf-8' }));
  let canvas: HTMLCanvasElement | null = null;
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    canvas = document.createElement('canvas');
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('chartExport: no 2D canvas');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const target = canvas;
    return await new Promise<Blob>((resolve, reject) =>
      target.toBlob((b) => (b ? resolve(b) : reject(new Error('chartExport: PNG encoding failed'))), 'image/png')
    );
  } finally {
    URL.revokeObjectURL(url);
    releaseCanvas(canvas);
  }
}

/** Standard PDF fonts are WinAnsi and pdf-lib throws otherwise: map the narrow no-break space before "%" and the borderline minus sign. */
export function toWinAnsi(text: string): string {
  return text.replaceAll('\u202f', '\u00a0').replaceAll('\u2212', '-');
}

/** Letters outside WinAnsi (Helvetica's encoding) would make pdf-lib throw, so they become "?". */
export function makeSafeText(font: PDFFont): (text: string) => string {
  const ok = new Map<string, boolean>();
  const encodable = (ch: string) => {
    let known = ok.get(ch);
    if (known === undefined) {
      try {
        font.encodeText(ch);
        known = true;
      } catch {
        known = false;
      }
      ok.set(ch, known);
    }
    return known;
  };
  return (text) =>
    Array.from(toWinAnsi(text.normalize('NFC')))
      .map((ch) => (encodable(ch) ? ch : '?'))
      .join('');
}


function hexToRgb01(hex: string): [number, number, number] {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`chartExport: unsupported colour ${hex}`);
  const n = Number.parseInt(m[1], 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** Rotation of a label in degrees; SVG is y-down, PDF y-up, hence the sign. */
function labelRotation(el: Element): number {
  const rot = /rotate\(\s*(-?[\d.]+)/.exec(el.getAttribute('transform') ?? '');
  return rot ? -Number(rot[1]) : 0;
}

/** A paper page the drawing is scaled onto, centred inside *margin* (pt). */
export interface PdfPage {
  width: number;
  height: number;
  margin: number;
}

export interface PdfOptions {
  /** Scale the drawing onto this page instead of a page of its own size. */
  paper?: PdfPage;
  /** Embedded fonts (e.g. `pdf/unicodeFont.ts`) instead of the standard Helvetica, whose WinAnsi letters print others as "?". */
  fonts?: (pdf: PdfDoc) => Promise<{ regular: PDFFont; bold: PDFFont }>;
}

/** Redraw a serialised chart as a one-page vector PDF (1 SVG unit = 1 pt, or scaled onto `paper`). */
export async function svgToPdf(markup: string, title: string, options: PdfOptions = {}): Promise<Blob> {
  return new Blob([(await svgToPdfBytes(markup, title, options)) as BlobPart], { type: 'application/pdf' });
}

export async function svgToPdfBytes(markup: string, title: string, { paper, fonts }: PdfOptions = {}): Promise<Uint8Array> {
  const { PDFDocument, StandardFonts, LineCapStyle, rgb, degrees, concatTransformationMatrix, pushGraphicsState, popGraphicsState } = await import('pdf-lib');
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml');
  const root = doc.documentElement;
  const { width: W, height: H } = viewBoxSize(root);

  const pdf = await PDFDocument.create();
  pdf.setTitle(title);
  pdf.setCreator('Examance');
  const page = pdf.addPage(paper ? [paper.width, paper.height] : [W, H]);
  if (paper) {
    const scale = Math.min((paper.width - 2 * paper.margin) / W, (paper.height - 2 * paper.margin) / H);
    page.pushOperators(pushGraphicsState(), concatTransformationMatrix(scale, 0, 0, scale, (paper.width - W * scale) / 2, (paper.height - H * scale) / 2));
  }
  const { regular, bold } = fonts ? await fonts(pdf) : { regular: await pdf.embedFont(StandardFonts.Helvetica), bold: await pdf.embedFont(StandardFonts.HelveticaBold) };
  const safe = new Map([regular, bold].map((f) => [f, makeSafeText(f)]));

  const num = (el: Element, name: string, fallback = 0) => {
    const v = el.getAttribute(name);
    return v ? Number(v) : fallback;
  };
  const color = (value: string | null) => {
    if (!value || value === 'none') return undefined;
    const [r, g, b] = hexToRgb01(value);
    return rgb(r, g, b);
  };

  const walk = (el: Element, groupOpacity: number) => {
    const opacity = groupOpacity * num(el, 'opacity', 1);
    switch (el.tagName) {
      case 'svg':
      case 'g':
        for (const child of Array.from(el.children)) walk(child, opacity);
        return;
      case 'title':
      case 'desc':
        return;
      case 'line': {
        const stroke = color(el.getAttribute('stroke'));
        if (!stroke) return;
        page.drawLine({
          start: { x: num(el, 'x1'), y: H - num(el, 'y1') },
          end: { x: num(el, 'x2'), y: H - num(el, 'y2') },
          thickness: num(el, 'stroke-width', 1),
          color: stroke,
          opacity: opacity * num(el, 'stroke-opacity', 1),
          lineCap: el.getAttribute('stroke-linecap') === 'round' ? LineCapStyle.Round : LineCapStyle.Butt,
          dashArray: el.getAttribute('stroke-dasharray')?.split(/[\s,]+/).map(Number).filter((n) => n > 0),
        });
        return;
      }
      case 'rect': {
        const h = num(el, 'height');
        page.drawRectangle({
          x: num(el, 'x'),
          y: H - num(el, 'y') - h,
          width: num(el, 'width'),
          height: h,
          color: color(el.getAttribute('fill')),
          opacity: opacity * num(el, 'fill-opacity', 1),
        });
        return;
      }
      case 'path': {
        // drawSvgPath flips the y axis itself around the given origin.
        const stroke = color(el.getAttribute('stroke'));
        page.drawSvgPath(el.getAttribute('d') ?? '', {
          x: 0,
          y: H,
          color: color(el.getAttribute('fill')),
          opacity: opacity * num(el, 'fill-opacity', 1),
          ...(stroke && {
            borderColor: stroke,
            borderWidth: num(el, 'stroke-width', 1),
            borderOpacity: opacity * num(el, 'stroke-opacity', 1),
          }),
        });
        return;
      }
      case 'text': {
        // A caption may be split into <tspan> runs of different colours (static vs. dynamic values); draw them one after another along the baseline.
        const tspans = Array.from(el.children).filter((c) => c.tagName === 'tspan');
        const size = num(el, 'font-size', 10);
        const font = num(el, 'font-weight', 400) >= 600 ? bold : regular;
        const runs = (tspans.length ? tspans : [el]).map((r) => ({
          text: safe.get(font)?.(r.textContent ?? '') ?? '',
          fill: r.getAttribute('fill') ?? el.getAttribute('fill'),
        }));
        if (!runs.some((r) => r.text.trim())) return;
        const widths = runs.map((r) => font.widthOfTextAtSize(r.text, size));
        const total = widths.reduce((a, b) => a + b, 0);
        const shift = { start: 0, middle: 0.5, end: 1 }[el.getAttribute('text-anchor') ?? 'start'] ?? 0;
        // The chart only rotates labels about their own anchor point.
        const angle = labelRotation(el);
        const cos = Math.cos((angle * Math.PI) / 180);
        const sin = Math.sin((angle * Math.PI) / 180);
        let offset = -shift * total;
        runs.forEach((r, k) => {
          page.drawText(r.text, {
            x: num(el, 'x') + offset * cos,
            y: H - num(el, 'y') + offset * sin,
            size,
            font,
            color: color(r.fill) ?? rgb(0, 0, 0),
            opacity,
            rotate: degrees(angle),
          });
          offset += widths[k];
        });
        return;
      }
      default:
        throw new Error(`chartExport: <${el.tagName}> is not supported in PDF export`);
    }
  };
  walk(root, 1);
  if (paper) page.pushOperators(popGraphicsState());

  return pdf.save();
}

