// Drawn pages against the real PDF (issue #352): compiles every sample with the engine, draws each page from the XDV (lib/latex/engine/xdvRender) and
// renders the PDF xdvipdfmx makes of the same XDV with pdf.js, both at 2 px per bp, and compares them pixel by pixel.
// Usage: npm run latex:render-compare   (tree: TEXLIVE_ROOT; ENGINE: an unpacked engine dir instead of the committed one; OUT=<dir> writes drawn|pdf|diff PNGs).
// Fails when a page that must be drawn falls back, or a drawn page misses ink the PDF has or differs on average by more than the threshold.
import fs from 'node:fs';
import path from 'node:path';
import { createCanvas, Path2D, type SKRSContext2D } from '@napi-rs/canvas';
import { TexEngine } from '../../src/lib/latex/engine/engine';
import type { DrawContext } from '../../src/lib/latex/engine/xdvRender/content';
import type { PathLike } from '../../src/lib/latex/engine/xdvRender/fonts';
import { PageRenderer, type CanvasHost } from '../../src/lib/latex/engine/xdvRender/renderer';
import { extractSourceMap } from '#lib/latex/sourceMap';
import { loadPdfjs } from '#lib/pdf/pdfjs';
import { openLocalCompiler } from './localCompile.mts';
import { SAMPLES } from './samples';

/** Samples whose pages must all be drawn (the TikZ ones included); the rest report what falls back. */
const MUST_DRAW = new Set(['exam', 'exam-solution', 'exercise-Stromkreis', 'exercise-Klassendiagramm', 'exercise-Struktogramm']);
const SCALE = 2;
/** Mean absolute grey difference (0-255) a drawn page may have; anti-aliasing alone stays far below. */
const MAX_MEAN = 1.5;
/** Share of the PDF's ink pixels the drawn page may lack (a missing glyph or rule shows here). */
const MAX_MISSING = 0.002;

const out = process.env.OUT;
if (out) fs.mkdirSync(out, { recursive: true });
const { tree, xetex, icuData, compile } = await openLocalCompiler();
const fontEngine = new TexEngine({ module: xetex, tree, icuData, format: null, incremental: false });
const host: CanvasHost<SKRSContext2D> = {
  create(width, height) {
    const ctx = createCanvas(width, height).getContext('2d');
    return { ctx: ctx as unknown as DrawContext, finish: () => ctx };
  },
  path: () => new Path2D() as unknown as PathLike,
};
const renderer = new PageRenderer(tree, (p, i, g, n) => fontEngine.glyphOutline(p, i, g, n), host);
const pdfjs = await loadPdfjs();
pdfjs.GlobalWorkerOptions.workerSrc = path.resolve('node_modules/pdfjs-dist/legacy/build/pdf.worker.min.mjs');

function grey(ctx: SKRSContext2D, w: number, h: number): Uint8Array {
  const d = ctx.getImageData(0, 0, w, h).data;
  const g = new Uint8Array(w * h);
  for (let i = 0; i < g.length; i++) g[i] = Math.round(0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]);
  return g;
}

let failed = false;
for (const sample of SAMPLES) {
  const { xdv, pdf } = await compile(extractSourceMap(sample.build(sample.exercises)).tex); // NOSONAR: samples compile one after another on one tree
  const doc = await pdfjs.getDocument({ data: pdf.slice(), disableFontFace: true, useSystemFonts: false }).promise; // NOSONAR: as above
  const prepared = await renderer.prepare(xdv); // NOSONAR: as above
  const report: string[] = [];
  for (const page of prepared.doc.pages) {
    const drawn = await renderer.render(prepared, page.number, SCALE); // NOSONAR: pages draw one after another
    if (!drawn.drawable) {
      report.push(`p${page.number} falls back (${drawn.reason})`);
      if (MUST_DRAW.has(sample.id)) failed = true;
      continue;
    }
    const pdfPage = await doc.getPage(page.number); // NOSONAR: as above
    const viewport = pdfPage.getViewport({ scale: SCALE });
    const w = Math.ceil(drawn.size.width * SCALE), h = Math.ceil(drawn.size.height * SCALE);
    const canvas = createCanvas(w, h);
    const ref = canvas.getContext('2d');
    ref.fillStyle = '#fff';
    ref.fillRect(0, 0, w, h);
    await pdfPage.render({ canvas: canvas as unknown as HTMLCanvasElement, canvasContext: ref as unknown as CanvasRenderingContext2D, viewport }).promise; // NOSONAR: as above
    const a = grey(drawn.image, w, h), b = grey(ref, w, h);
    let sum = 0, ink = 0, missing = 0;
    for (let i = 0; i < a.length; i++) {
      sum += Math.abs(a[i] - b[i]);
      if (b[i] < 128) {
        ink++;
        if (a[i] > 200) missing++;
      }
    }
    const mean = sum / a.length, miss = missing / Math.max(1, ink);
    const ok = mean <= MAX_MEAN && miss <= MAX_MISSING;
    if (!ok) failed = true;
    report.push(`p${page.number} mean ${mean.toFixed(2)} missing ${(100 * miss).toFixed(2)} %${ok ? '' : ' FAIL'}`);
    if (out) {
      const side = createCanvas(w * 3, h);
      const sc = side.getContext('2d');
      sc.drawImage(drawn.image.canvas, 0, 0);
      sc.drawImage(canvas, w, 0);
      const diff = sc.createImageData(w, h);
      for (let i = 0; i < a.length; i++) {
        const d = Math.min(255, Math.abs(a[i] - b[i]) * 4);
        diff.data.set([255, 255 - d, 255 - d, 255], i * 4);
      }
      sc.putImageData(diff, 2 * w, 0);
      fs.writeFileSync(path.join(out, `${sample.id}-p${page.number}.png`), side.toBuffer('image/png'));
    }
  }
  console.log(`${sample.id}: ${report.join('; ')}`);
}
if (failed) process.exitCode = 1;
