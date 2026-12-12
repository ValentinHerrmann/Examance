import { afterEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument, PDFPage } from 'pdf-lib';
import type { RubricContent } from '../src/lib/db/schema';
import { CM } from '../src/lib/pdf/labelKit';
import { renderRubricPdf, type RubricPdfLabels } from '../src/lib/gradebook/rubricPdf';

const labels: RubricPdfLabels = {
  criterion: 'Kriterium',
  description: 'Beschreibung',
  factor: 'Faktor',
  weight: 'Gewicht',
  points: 'Punkte',
  grade: 'Note',
  total: 'Summe',
  finalGrade: 'Note',
  student: 'Name',
  comment: 'Kommentar',
  date: 'Datum',
  topic: 'Thema',
  bonus: 'Bonus',
  level: (l) => String(l),
  teamMode: (m) => (m === 'individual' ? 'individuell' : 'gemeinsam'),
};

const MARGIN = 1 * CM;

function content(levelText: string, rows: number): RubricContent {
  return {
    mode: 'points',
    levels: [0, 1, 2, 3],
    grades: [
      {
        id: 'g1',
        title: 'Präsentation',
        sections: [{ id: 's1', title: 'Inhalt', rows: Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, kind: 'criterion' as const, title: `Kriterium ${i}`, levelTexts: [levelText, levelText, levelText, levelText] })) }],
      },
    ],
  };
}

/** Every rectangle's bottom edge and every text baseline drawn while rendering. */
async function drawnBottoms(c: RubricContent): Promise<{ bottoms: number[]; pages: number; texts: string[] }> {
  const bottoms: number[] = [];
  const texts: string[] = [];
  const rect = PDFPage.prototype.drawRectangle;
  const text = PDFPage.prototype.drawText;
  vi.spyOn(PDFPage.prototype, 'drawRectangle').mockImplementation(function (this: PDFPage, opts) {
    bottoms.push(opts?.y ?? 0);
    rect.call(this, opts);
  });
  vi.spyOn(PDFPage.prototype, 'drawText').mockImplementation(function (this: PDFPage, value, opts) {
    bottoms.push(opts?.y ?? 0);
    texts.push(value);
    text.call(this, value, opts);
  });
  const bytes = await renderRubricPdf([{ title: 'Bogen', content: c }], labels);
  const pages = (await PDFDocument.load(bytes)).getPageCount();
  return { bottoms, pages, texts };
}

describe('renderRubricPdf page breaks (issue #387)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('never draws a row with long level texts below the bottom margin', async () => {
    const { bottoms, pages } = await drawnBottoms(content('sehr lange Beschreibung der Stufe '.repeat(12), 12));
    expect(pages).toBeGreaterThan(1);
    expect(Math.min(...bottoms)).toBeGreaterThanOrEqual(MARGIN - 0.01);
  });

  it('splits a row taller than a page over pages instead of running off it', async () => {
    const { bottoms, pages } = await drawnBottoms(content('Wort '.repeat(1500), 1));
    expect(pages).toBeGreaterThan(1);
    expect(Math.min(...bottoms)).toBeGreaterThanOrEqual(MARGIN - 0.01);
  });

  it('keeps line breaks of the intro instead of printing "?" (regression)', async () => {
    const { texts } = await drawnBottoms({ ...content('kurz', 2), intro: 'Erste Zeile\nZweite **fett**' });
    expect(texts.join(' ')).not.toContain('?');
    expect(texts).toContain('fett');
  });

  it('starts every grade on its own page and fits a 25-row grade on one', async () => {
    const one = content('Kleine Lücken, aber verständlich', 25);
    const two: RubricContent = { ...one, grades: [one.grades[0], { ...one.grades[0], id: 'g2', sections: [{ ...one.grades[0].sections[0], id: 's2', rows: one.grades[0].sections[0].rows.map((r) => ({ ...r, id: `x${r.id}` })) }] }] };
    expect((await drawnBottoms(two)).pages).toBe(2);
  });
});
