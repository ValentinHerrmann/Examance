/** Rendering and QR decoding of one uploaded scan page for `ingest.ts`; a page the QR reader failed on is told apart from a page without a code. */
import { errorText } from "#lib/utils/errorText";
import { releaseCanvas } from "#lib/utils/canvas";
import type { PageViewport, PDFPageProxy } from "pdfjs-dist";
import type { QrWorkerRequest, QrWorkerResponse } from "#lib/workers/qrWorker";

/** The QR reader itself failed (worker crash, WASM not loaded): the page's student is unknown, never "no code on this page". */
export class QrDecodeFailed extends Error {
  constructor(cause: unknown) {
    super(`QR decoding failed: ${errorText(cause)}`, { cause });
    this.name = "QrDecodeFailed";
  }
}

function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("No 2D canvas context");
  return ctx;
}

export async function renderPage(page: PDFPageProxy, viewport: PageViewport): Promise<ImageData> {
  const canvas = document.createElement("canvas");
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  try {
    const ctx = context2d(canvas);
    await page.render({ canvasContext: ctx, canvas, viewport } as any).promise;
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    releaseCanvas(canvas);
  }
}

/** Where a page code can sit, as fractions of an A4 page with a margin for skewed scans: 75.5-89.5 mm from the cut side (77-91 mm on sheets printed before issue #227), 6-20 mm from the top (Schulaufgabe.sty section 11, lib/qr/cutCorner.ts PAGE_CODE). */
const CODE_SPOT = { from: 67 / 210, to: 99 / 210, top: 0, bottom: 28 / 297 };
/** Render scale of the closer look: about 430 dpi. */
const CODE_SPOT_SCALE = 6;

export async function renderCodeSpot(page: PDFPageProxy, side: "left" | "right"): Promise<ImageData> {
  const base = page.getViewport({ scale: CODE_SPOT_SCALE });
  const x0 = Math.round(base.width * (side === "left" ? CODE_SPOT.from : 1 - CODE_SPOT.to));
  const w = Math.round(base.width * (CODE_SPOT.to - CODE_SPOT.from));
  const h = Math.round(base.height * CODE_SPOT.bottom);
  const viewport = page.getViewport({ scale: CODE_SPOT_SCALE, offsetX: -x0, offsetY: 0 });
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  try {
    const ctx = context2d(canvas);
    await page.render({ canvasContext: ctx, canvas, viewport } as any).promise;
    return ctx.getImageData(0, 0, w, h);
  } finally {
    releaseCanvas(canvas);
  }
}

/** Every QR text on the page; [] when it holds none. Throws `QrDecodeFailed` when the reader failed, so the page is never glued to the previous student. */
export async function decodeQr(pool: { dispatch(request: QrWorkerRequest): Promise<QrWorkerResponse> } | null, imageData: ImageData): Promise<string[]> {
  if (!pool) return [];
  let res: QrWorkerResponse;
  try {
    res = await pool.dispatch({ type: "QR_DECODE", imageData });
  } catch (err) {
    throw new QrDecodeFailed(err);
  }
  return res.type === "QR_CODES" ? res.texts : [];
}
