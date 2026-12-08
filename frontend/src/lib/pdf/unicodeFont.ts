/** Liberation Sans (OFL, metric-compatible with Arial and Helvetica) for PDFs whose text must keep every letter (seating plans: Ş, ğ, ł in names), where the standard fonts print "?". Loaded only on use; subsets are embedded. */
import type { PDFDocument, PDFFont } from 'pdf-lib';
import regularUrl from './fonts/LiberationSans-Regular.ttf?url';
import boldUrl from './fonts/LiberationSans-Bold.ttf?url';

export interface UnicodeFonts {
  regular: PDFFont;
  bold: PDFFont;
}

let bytes: Promise<[ArrayBuffer, ArrayBuffer]> | null = null;

function fontBytes(): Promise<[ArrayBuffer, ArrayBuffer]> {
  bytes ??= Promise.all([regularUrl, boldUrl].map(async (url) => {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Font ${url}: HTTP ${res.status}`);
    return res.arrayBuffer();
  })) as Promise<[ArrayBuffer, ArrayBuffer]>;
  bytes.catch(() => (bytes = null));
  return bytes;
}

/** Embeds both weights into *pdf*. */
export async function embedUnicodeFonts(pdf: PDFDocument): Promise<UnicodeFonts> {
  const [{ default: fontkit }, [regular, bold]] = await Promise.all([import('@pdf-lib/fontkit'), fontBytes()]);
  pdf.registerFontkit(fontkit);
  return { regular: await pdf.embedFont(regular, { subset: true }), bold: await pdf.embedFont(bold, { subset: true }) };
}

/** Text width in the bold weight, as the PDF will draw it; for laying out a drawing before it becomes a PDF. */
export async function boldMeasure(): Promise<(text: string, size: number) => number> {
  const { PDFDocument } = await import('pdf-lib');
  const { bold } = await embedUnicodeFonts(await PDFDocument.create());
  return (text, size) => bold.widthOfTextAtSize(text, size);
}
