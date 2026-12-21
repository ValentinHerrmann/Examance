import type { PDFFont } from 'pdf-lib';

/** Standard PDF fonts are WinAnsi and pdf-lib throws otherwise: map the narrow no-break space before "%" and the borderline minus sign. */
export function toWinAnsi(text: string): string {
  return text.replaceAll('\u202f', '\u00a0').replaceAll('\u2212', '-');
}

/** Letters outside WinAnsi (Helvetica's encoding) would make pdf-lib throw, so they become "?". */
export function makeSafeText(font: PDFFont): (text: string) => string {
  const ok = new Map<string, boolean>();
  const encodable = (ch: string) => {
    let known = ok.get(ch);
    if (known === undefined) {
      try {
        font.encodeText(ch);
        known = true;
      } catch {
        known = false;
      }
      ok.set(ch, known);
    }
    return known;
  };
  return (text) =>
    Array.from(toWinAnsi(text.normalize('NFC')))
      .map((ch) => (encodable(ch) ? ch : '?'))
      .join('');
}
