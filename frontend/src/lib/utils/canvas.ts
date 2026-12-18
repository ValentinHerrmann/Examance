/** Frees a canvas's pixels now: WebKit keeps a dropped canvas's backing store until GC and ends the tab once the sum passes its canvas cap (iPad crashes). Call it on every large canvas you drop. */
export function releaseCanvas(canvas: HTMLCanvasElement | undefined | null): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

type RenderablePage = { render(params: any): { promise: Promise<unknown> } };

/** Thrown when the browser gives no 2D context (canvas budget spent); callers that skip the page catch it. */
export class NoCanvasContextError extends Error {
  constructor() {
    super('Failed to get 2d context for PDF rendering');
    this.name = 'NoCanvasContextError';
  }
}

/** The rendered canvas with its context, so callers read pixels without asking for the context twice. */
async function renderOnto(page: RenderablePage, viewport: { width: number; height: number }, roundUp: boolean): Promise<{ canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D }> {
  const canvas = document.createElement('canvas');
  canvas.width = roundUp ? Math.ceil(viewport.width) : viewport.width;
  canvas.height = roundUp ? Math.ceil(viewport.height) : viewport.height;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new NoCanvasContextError();
    await page.render({ canvasContext: ctx, canvas, viewport }).promise;
    return { canvas, ctx };
  } catch (error) {
    releaseCanvas(canvas);
    throw error;
  }
}

/** Renders one pdf.js page onto a fresh canvas the size of *viewport* (rounded up with `roundUp`, else cut as a plain size assignment does); the caller frees it with `releaseCanvas`. */
export async function renderPageToCanvas(page: RenderablePage, viewport: { width: number; height: number }, roundUp = false): Promise<HTMLCanvasElement> {
  return (await renderOnto(page, viewport, roundUp)).canvas;
}

/** A pdf.js page's pixels at *viewport* size; the canvas is freed even when the page fails, and a missing 2D context throws `NoCanvasContextError` before any render. */
export async function renderPageToImageData(page: RenderablePage, viewport: { width: number; height: number }): Promise<ImageData> {
  const { canvas, ctx } = await renderOnto(page, viewport, false);
  try {
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    releaseCanvas(canvas);
  }
}
