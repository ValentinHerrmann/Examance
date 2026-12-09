import { describe, expect, it } from 'vitest';
import * as lib from 'pdf-lib';
import { drawStudentHeader, studentHeaderBox } from '#lib/export/gradedPdf';
import { PAGE_CODE, STICKER_SPOT, TAB_SIDE, TAB_TOP } from '#lib/qr/cutCorner';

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

  it('keeps the stamp above the page codes and clear of the sticker spot and cut tab (#419)', async () => {
    const { page: p, font } = await page();
    const calls: { text: string; x: number; y: number; size: number }[] = [];
    p.drawText = ((text: string, o: { x: number; y: number; size: number }) => { calls.push({ text, ...o }); }) as typeof p.drawText;
    drawStudentHeader(lib, p, font, 'Müller-Lüdenscheidt, Anna-Katharina Sophie Charlotte', { x: 100, width: 595 });
    const { text, x, y, size } = calls[0];
    const box = studentHeaderBox(font);
    const width = font.widthOfTextAtSize(text, size);
    expect(842 - y + (font.heightAtSize(size) - font.heightAtSize(size, { descender: false }))).toBeLessThan(PAGE_CODE.bottomFromTop - PAGE_CODE.size);
    expect(box.capFromTop).toBeGreaterThan(0);
    expect(width).toBeLessThanOrEqual(2 * box.halfWidth);
    expect(x - 100).toBeGreaterThan(STICKER_SPOT.fromSideBooklet + STICKER_SPOT.size);
    expect(x - 100 + width).toBeLessThan(595 - TAB_TOP * (1 - box.capFromTop / TAB_SIDE));
  });
});
