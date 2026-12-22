import { describe, expect, it, vi } from 'vitest';
import type { PDFDocumentProxy } from 'pdfjs-dist';

const destroy = vi.fn(async () => {});
const doc = {
  numPages: 2,
  loadingTask: { destroy },
  getPage: vi.fn(async () => {
    throw new Error('broken page');
  }),
};

vi.mock('../src/lib/pdf/pdfjs', () => ({
  loadPdfjs: async () => ({ getDocument: () => ({ promise: Promise.resolve(doc) }) }),
}));

const { openScanPdf, ScanPageRenderer } = await import('../src/lib/components/grading/scanPageRenderer');

describe('openScanPdf (#461)', () => {
  it('destroys the document when a page does not open', async () => {
    await expect(openScanPdf(new Uint8Array([1]), () => false)).rejects.toThrow('broken page');
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});

describe('ScanPageRenderer.shown (#483)', () => {
  it('counts only rendered pages of a PDF, every page of a stack without one', async () => {
    const canvas = { getContext: () => ({}) } as unknown as HTMLCanvasElement;
    const onRendered = vi.fn();
    const renderer = new ScanPageRenderer({ canvas: () => canvas, pageEls: () => [undefined, undefined], viewport: () => undefined, onRendered });
    expect(renderer.shown(2)).toBe(true);
    const pdf = { getPage: vi.fn(async () => ({ getViewport: () => ({ width: 10, height: 10 }), view: [0, 0, 10, 10], render: () => ({ promise: Promise.resolve() }) })) };
    renderer.setDocument(pdf as unknown as PDFDocumentProxy);
    expect(renderer.shown(1)).toBe(false);
    renderer.observe();
    await vi.waitFor(() => expect(onRendered).toHaveBeenCalledTimes(2));
    expect(renderer.shown(1)).toBe(true);
  });
});
