/** The pages the browser engine drew for one preview pane (issue #352): filled from the compile's `page` messages, shown by `DrawnPagesViewer`. */
import type { DrawnPage } from './compiler';

let stamps = 0;
/** Orders drawn pages and PDFs by arrival: a pane shows the newer of the two for each page. */
export function nextStamp(): number {
  return ++stamps;
}

export interface DrawnPageView {
  /** Null: the page could not be drawn exactly, the viewer shows it from the PDF. */
  bitmap: ImageBitmap | null;
  /** Page size in bp. */
  width: number;
  height: number;
  /** Device pixels per bp it was drawn at. */
  scale: number;
  stamp: number;
  /** The compile that drew it (`EditorPreview`'s counter). */
  generation: number;
}

/** Whether page `drawn` must show from the PDF: nothing drawn, drawn by an older compile than the shown PDF (a cache hit, a compile in Exact PDF mode), or too blurry at the shown scale. */
export function needsPdfRender(drawn: Pick<DrawnPageView, 'bitmap' | 'scale' | 'generation'> | undefined, pdfGeneration: number, wantedScale: number): boolean {
  return !drawn?.bitmap || drawn.generation < pdfGeneration || drawn.scale < wantedScale * 0.9;
}

/** Pages a pane shows: the PDF's count once the PDF comes from a newer compile than the last one that drew, otherwise the drawing compile's count. */
export function pageCountOf(drawn: { count: number | null; countGeneration: number; drawnPages: number }, pdf: { generation: number; pages: number } | null): number {
  if (pdf && (drawn.count === null || pdf.generation > drawn.countGeneration)) return pdf.pages;
  return drawn.count ?? Math.max(drawn.drawnPages, pdf?.pages ?? 0);
}

export class DrawnPages {
  /** By page index; a page without an entry shows from the PDF too. */
  pages = $state.raw<(DrawnPageView | undefined)[]>([]);
  /** Page count of the last compile that drew, or null. */
  count = $state<number | null>(null);
  /** The compile `count` comes from. */
  countGeneration = 0;
  /** The compile of each PDF the pane was given, by URL. */
  private readonly pdfGenerations = new Map<string, number>();
  /** The compile drawing now. */
  private generation = 0;
  /** Device pixels per bp the pane shows pages at; the next compile draws at it. */
  scale = 2;
  /** Pages since the last `begin`, so the latency of the first one can be logged. */
  private startedAt = 0;
  private first = true;

  /** Compile `generation` starts drawing. */
  begin(generation: number): void {
    this.generation = generation;
    this.startedAt = performance.now();
    this.first = true;
  }

  put(p: DrawnPage, scale: number): void {
    if (this.first) {
      // Duration only: from the compile request to the first drawn page.
      console.info(`[preview] drawn page ${p.page} after ${Math.round(performance.now() - this.startedAt)} ms`);
      this.first = false;
    }
    const next = [...this.pages];
    next[p.page - 1]?.bitmap?.close();
    next[p.page - 1] = { bitmap: p.bitmap, width: p.width, height: p.height, scale, stamp: nextStamp(), generation: this.generation };
    this.pages = next;
  }

  /** The compile has `count` pages: later ones are gone. */
  done(count: number): void {
    for (const gone of this.pages.slice(count)) gone?.bitmap?.close();
    this.pages = this.pages.slice(0, count);
    this.count = count;
    this.countGeneration = this.generation;
  }

  /** The pane's PDF at `url` comes from compile `generation`; only the newest few URLs are kept. */
  setPdfGeneration(url: string, generation: number): void {
    this.pdfGenerations.set(url, generation);
    for (const old of [...this.pdfGenerations.keys()].slice(0, -4)) this.pdfGenerations.delete(old);
  }

  /** The compile of the PDF at `url`; 0 for one restored from the cache before any compile. */
  pdfGeneration(url: string): number {
    return this.pdfGenerations.get(url) ?? 0;
  }

  clear(): void {
    this.done(0);
    this.count = null;
    this.countGeneration = 0;
    this.pdfGenerations.clear();
  }
}
