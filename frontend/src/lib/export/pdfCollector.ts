/** Appends PDFs into one document; `duplex` pads each to an even page count, so two-sided printing starts every part on a new sheet. */
export async function pdfCollector(title: string, duplex: boolean) {
  const lib = await import('pdf-lib');
  const out = await lib.PDFDocument.create();
  out.setTitle(title);
  return {
    async add(bytes: Uint8Array) {
      const src = await lib.PDFDocument.load(bytes);
      const pages = await out.copyPages(src, src.getPageIndices());
      for (const page of pages) out.addPage(page);
      if (duplex && pages.length % 2 === 1) {
        const { width, height } = pages[pages.length - 1].getSize();
        out.addPage([width, height]);
      }
    },
    get pageCount() {
      return out.getPageCount();
    },
    save: () => out.save(),
  };
}

export type PdfCollector = Awaited<ReturnType<typeof pdfCollector>>;
