/** Frees a canvas's pixels now: WebKit keeps a dropped canvas's backing store until GC and ends the tab once the sum passes its canvas cap (iPad crashes). Call it on every large canvas you drop. */
export function releaseCanvas(canvas: HTMLCanvasElement | undefined | null): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}

/** Renders one pdf.js page onto a fresh canvas the size of *viewport* (rounded up with `roundUp`, else cut as a plain size assignment does); the caller frees it with `releaseCanvas`. */
export async function renderPageToCanvas(
  page: { render(params: any): { promise: Promise<unknown> } },
  viewport: { width: number; height: number },
  roundUp = false
): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = roundUp ? Math.ceil(viewport.width) : viewport.width;
  canvas.height = roundUp ? Math.ceil(viewport.height) : viewport.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas context');
  await page.render({ canvasContext: ctx, canvas, viewport }).promise;
  return canvas;
}
