import { describe, expect, it } from 'vitest';
import { parseInline, parseSheetMarkdown, plainSheetText } from '#lib/gradebook/sheetMarkdown';

describe('sheet Markdown subset (issue #387)', () => {
  it('reads bold, italic and both', () => {
    expect(parseInline('a **b** *c* ***d***')).toEqual([{ text: 'a ' }, { text: 'b', bold: true }, { text: ' ' }, { text: 'c', italic: true }, { text: ' ' }, { text: 'd', bold: true, italic: true }]);
    expect(parseInline('__b__ _c_')).toEqual([{ text: 'b', bold: true }, { text: ' ' }, { text: 'c', italic: true }]);
  });

  it('keeps unpaired markers, snake_case and escapes as text', () => {
    expect(parseInline('3 * 4 und **offen')).toEqual([{ text: '3 * 4 und **offen' }]);
    expect(parseInline('xxx_admin_login')).toEqual([{ text: 'xxx_admin_login' }]);
    expect(parseInline('\\*nicht kursiv\\*')).toEqual([{ text: '*nicht kursiv*' }]);
  });

  it('splits paragraphs, line breaks and lists', () => {
    const blocks = parseSheetMarkdown('Erste Zeile\nzweite Zeile\n\n- Punkt A\n  weiter\n2. Punkt B\nNach der Liste');
    expect(blocks.map((b) => [b.kind, b.marker, b.lines.length, b.gap])).toEqual([
      ['para', undefined, 2, false],
      ['bullet', undefined, 2, true],
      ['number', '2.', 1, false],
      ['para', undefined, 1, false],
    ]);
  });

  it('gives plain text for labels', () => {
    expect(plainSheetText('**Vollständigkeit**\nmind. *6* Anforderungen')).toBe('Vollständigkeit mind. 6 Anforderungen');
  });

  it('drops a trailing backslash instead of printing "undefined" (regression)', () => {
    expect(parseInline('blalla\\')).toEqual([{ text: 'blalla' }]);
    expect(parseInline('a \\# b')).toEqual([{ text: 'a # b' }]);
  });

  it('reads # and ## headings, keeps #hashtags as text', () => {
    const blocks = parseSheetMarkdown('# Titel\n## Unter *titel*\n#hashtag\n### drei');
    expect(blocks.map((b) => [b.kind, b.level])).toEqual([['heading', 1], ['heading', 2], ['para', undefined]]);
    expect(blocks[1].lines[0]).toEqual([{ text: 'Unter ' }, { text: 'titel', italic: true }]);
    expect(blocks[2].lines.map((l) => l[0].text)).toEqual(['#hashtag', '### drei']);
  });
});

