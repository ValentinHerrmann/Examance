import { describe, expect, it } from 'vitest';
import * as lib from 'pdf-lib';
import { drawStudentHeader, TEMPLATE_TOP_MARGIN_PT } from '#lib/export/gradedPdf';

async function page() {
  const doc = await lib.PDFDocument.create();
  return { doc, page: doc.addPage([595, 842]), font: await doc.embedFont(lib.StandardFonts.Helvetica) };
}

describe('drawStudentHeader', () => {
  it('stamps names, including letters Helvetica cannot encode and very long ones, without throwing', async () => {
    const { doc, page: p, font } = await page();
    for (const name of ['Müller, Anna', 'Łukasz, Żółć 你好', 'X'.repeat(500)]) drawStudentHeader(lib, p, font, name);
    expect((await doc.save()).length).toBeGreaterThan(0);
  });

  it('draws nothing for an empty name', async () => {
    const { page: p, font } = await page();
    const before = p.node.normalizedEntries().Contents;
    drawStudentHeader(lib, p, font, ' , ');
    expect(p.node.normalizedEntries().Contents).toBe(before);
  });

  it('keeps the stamp in the free top margin, clear of the QR box below it (#419)', async () => {
    const { page: p, font } = await page();
    const calls: { x: number; y: number; size: number }[] = [];
    p.drawText = ((_: string, o: { x: number; y: number; size: number }) => { calls.push(o); }) as typeof p.drawText;
    drawStudentHeader(lib, p, font, 'Müller, Anna', { x: 100, width: 595 });
    const { y, size, x } = calls[0];
    expect(842 - y + Math.abs(font.heightAtSize(size, { descender: true }) - font.heightAtSize(size, { descender: false }))).toBeLessThan(TEMPLATE_TOP_MARGIN_PT - 5);
    expect(842 - y - font.heightAtSize(size, { descender: false })).toBeGreaterThan(0);
    expect(x).toBeGreaterThan(100);
  });
});
