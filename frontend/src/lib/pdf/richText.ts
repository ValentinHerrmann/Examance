/** Markdown-subset text (`gradebook/sheetMarkdown.ts`) laid out and drawn with pdf-lib: word wrap across bold/italic runs, line breaks, paragraphs, lists with a hanging indent. Italic is the regular or bold face slanted. pdf-lib is passed in. */
import type { PDFFont, PDFPage, RGB } from 'pdf-lib';
import type { MdBlock, MdRun } from '#lib/gradebook/sheetMarkdown';

export interface RichFonts {
  regular: PDFFont;
  bold: PDFFont;
  /** Replaces letters the fonts cannot draw. */
  safe: (text: string) => string;
}

export interface RichStyle {
  size: number;
  color: RGB;
  bold?: boolean;
  italic?: boolean;
  /** Line height; 1.2 × size when absent. */
  leading?: number;
}

export interface RichSeg {
  x: number;
  text: string;
  font: PDFFont;
  size: number;
  italic: boolean;
  color: RGB;
}

/** One laid-out line; offsets are from the top of the text block. */
export interface RichLine {
  top: number;
  bottom: number;
  baseline: number;
  width: number;
  segs: RichSeg[];
}

/** Slant of the italic face in degrees. */
const ITALIC_SLANT = 11;

const leadingOf = (style: RichStyle) => style.leading ?? style.size * 1.2;

interface Word {
  text: string;
  run: MdRun;
  /** A space stood before it. */
  spaced: boolean;
}

/** The words of *runs* in order, each with its run (its face). */
function wordsOf(fonts: RichFonts, runs: readonly MdRun[]): Word[] {
  const words: Word[] = [];
  let spaced = false;
  for (const run of runs) {
    for (const token of fonts.safe(run.text).split(/(\s+)/)) {
      if (!token) continue;
      if (/^\s+$/.test(token)) spaced = true;
      else {
        words.push({ text: token, run, spaced: spaced && words.length > 0 });
        spaced = false;
      }
    }
  }
  return words;
}

/** Fills lines left to right; a new line starts at *indent*. */
class LineFiller {
  lines: RichSeg[][] = [];
  line: RichSeg[] = [];
  x: number;

  constructor(
    private readonly fonts: RichFonts,
    private readonly style: RichStyle,
    private readonly width: number,
    private readonly indent: number
  ) {
    this.x = indent;
  }

  fontOf(run: MdRun) {
    return run.bold || this.style.bold ? this.fonts.bold : this.fonts.regular;
  }

  /** Breaks first unless *w* more still fits (or the line is empty). */
  room(w: number): boolean {
    if (!this.line.length || this.x + w <= this.width) return true;
    this.lines.push(this.line);
    this.line = [];
    this.x = this.indent;
    return false;
  }

  push(text: string, run: MdRun): void {
    const font = this.fontOf(run);
    this.line.push({ x: this.x, text, font, size: this.style.size, italic: !!(run.italic || this.style.italic), color: this.style.color });
    this.x += font.widthOfTextAtSize(text, this.style.size);
  }

  word(word: Word): void {
    const font = this.fontOf(word.run);
    const size = this.style.size;
    const gap = word.spaced ? font.widthOfTextAtSize(' ', size) : 0;
    const w = font.widthOfTextAtSize(word.text, size);
    if (this.room(gap + w) && gap) this.push(' ', word.run);
    if (w <= this.width - this.indent) {
      this.push(word.text, word.run);
      return;
    }
    // A word wider than the line (a URL): cut it anywhere.
    for (const ch of word.text) {
      this.room(font.widthOfTextAtSize(ch, size));
      this.push(ch, word.run);
    }
  }

  done(): RichSeg[][] {
    if (this.line.length || this.lines.length === 0) this.lines.push(this.line);
    return this.lines;
  }
}

/** Lines of *runs* within *width*, starting at *indent*; breaks at spaces, inside a word only when it alone is too wide. */
export function wrapRuns(fonts: RichFonts, runs: readonly MdRun[], style: RichStyle, width: number, indent = 0): RichSeg[][] {
  const filler = new LineFiller(fonts, style, width, indent);
  for (const word of wordsOf(fonts, runs)) filler.word(word);
  return filler.done();
}

/** The bullet or number of a list item, at the left edge. */
function markerSeg(fonts: RichFonts, block: MdBlock, style: RichStyle): RichSeg | null {
  const marker = block.kind === 'bullet' ? '•' : (block.marker ?? '');
  if (!marker) return null;
  return { x: 0, text: fonts.safe(marker), font: style.bold ? fonts.bold : fonts.regular, size: style.size, italic: false, color: style.color };
}

function lineWidth(segs: readonly RichSeg[]): number {
  const last = segs.at(-1);
  return last ? last.x + last.font.widthOfTextAtSize(last.text, last.size) : 0;
}

/** A heading's style: bold, `#` a quarter larger, `##` a tenth. */
function blockStyle(block: MdBlock, style: RichStyle): RichStyle {
  if (block.kind !== 'heading') return style;
  const size = style.size * (block.level === 1 ? 1.25 : 1.1);
  return { ...style, size, bold: true, leading: undefined };
}

/** *blocks* laid out within *width*: one `RichLine` per printed line, and the total height. */
export function layoutBlocks(fonts: RichFonts, blocks: readonly MdBlock[], style: RichStyle, width: number): { lines: RichLine[]; height: number } {
  const out: RichLine[] = [];
  let y = 0;
  for (const block of blocks) {
    const own = blockStyle(block, style);
    const leading = leadingOf(own);
    if ((block.gap || block.kind === 'heading') && out.length) y += leadingOf(style) * 0.4;
    const lead = markerSeg(fonts, block, own);
    const indent = lead ? lead.font.widthOfTextAtSize(`${lead.text} `, own.size) : 0;
    const segLines = block.lines.flatMap((runs) => wrapRuns(fonts, runs, own, width, indent));
    segLines.forEach((segs, i) => {
      const all = lead && i === 0 ? [lead, ...segs] : segs;
      out.push({ top: y, bottom: y + leading, baseline: y + own.size, width: lineWidth(all), segs: all });
      y += leading;
    });
  }
  return { lines: out, height: y };
}

/** Draws *lines* with their block's top at (*x*, *top*); with *from* and *to* only the lines starting in that band, moved up by *from*. */
export function drawLines(lib: typeof import('pdf-lib'), page: PDFPage, lines: readonly RichLine[], x: number, top: number, from = 0, to = Infinity): void {
  for (const line of lines) {
    if (line.top < from || line.top >= to) continue;
    for (const seg of line.segs) {
      if (!seg.text.trim()) continue;
      page.drawText(seg.text, { x: x + seg.x, y: top - (line.baseline - from), size: seg.size, font: seg.font, color: seg.color, ...(seg.italic ? { ySkew: lib.degrees(ITALIC_SLANT) } : {}) });
    }
  }
}

/** Shifts *lines* down by *dy* (stacking blocks in one cell). */
export const shiftLines = (lines: readonly RichLine[], dy: number): RichLine[] => lines.map((l) => ({ ...l, top: l.top + dy, bottom: l.bottom + dy, baseline: l.baseline + dy }));
