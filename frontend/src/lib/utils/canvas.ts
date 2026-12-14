/** Frees a canvas's pixels now: WebKit keeps a dropped canvas's backing store until GC and ends the tab once the sum passes its canvas cap (iPad crashes). Call it on every large canvas you drop. */
export function releaseCanvas(canvas: HTMLCanvasElement | undefined | null): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

type RenderablePage = { render(params: any): { promise: Promise<unknown> } };

/** Renders one pdf.js page onto a fresh canvas the size of *viewport* (rounded up with `roundUp`, else cut as a plain size assignment does); the caller frees it with `releaseCanvas`. */
export async function renderPageToCanvas(page: RenderablePage, viewport: { width: number; height: number }, roundUp = false): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = roundUp ? Math.ceil(viewport.width) : viewport.width;
  canvas.height = roundUp ? Math.ceil(viewport.height) : viewport.height;
  try {
    await page.render({ canvasContext: canvas.getContext('2d')!, canvas, viewport }).promise;
  } catch (error) {
    releaseCanvas(canvas);
    throw error;
  }
  return canvas;
}

/** A pdf.js page's pixels at *viewport* size; the canvas is freed even when the page fails, and a missing 2D context throws before any render. */
export async function renderPageToImageData(page: RenderablePage, viewport: { width: number; height: number }): Promise<ImageData> {
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  try {
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('No 2D canvas context');
    await page.render({ canvasContext: ctx, canvas, viewport }).promise;
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    releaseCanvas(canvas);
  }
}
