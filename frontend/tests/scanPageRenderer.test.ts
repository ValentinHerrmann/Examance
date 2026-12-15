import { describe, expect, it, vi } from 'vitest';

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

const { openScanPdf } = await import('../src/lib/components/grading/scanPageRenderer');

describe('openScanPdf (#461)', () => {
  it('destroys the document when a page does not open', async () => {
    await expect(openScanPdf(new Uint8Array([1]), () => false)).rejects.toThrow('broken page');
    expect(destroy).toHaveBeenCalledTimes(1);
  });
});
