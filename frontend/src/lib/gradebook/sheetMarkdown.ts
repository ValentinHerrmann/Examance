/** The small Markdown subset of criterion-sheet texts (issue #387): `#`/`##` headings, **bold**, *italic*, line breaks, blank-line paragraphs, "- " and "1. " lists. Pure; drawn by `rubricPdf.ts` and `components/rubrics/SheetMarkdown.svelte`. */

export interface MdRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

/** A paragraph or one list item; *lines* are its hard line breaks, *gap* a blank line before it. */
export interface MdBlock {
  kind: 'para' | 'bullet' | 'number' | 'heading';
  /** Headings: 1 for `#`, 2 for `##`. */
  level?: 1 | 2;
  /** The number as typed ("3."), for numbered items. */
  marker?: string;
  lines: MdRun[][];
  gap: boolean;
}

const HEADING = /^ {0,3}(#{1,2})[ \t]/;
const LIST = /^ {0,3}(?:([-*•])|(\d{1,3}[.)]))[ \t]/;
const MARKER = /^(\*\*|__|\*|_)/;
const WORD = /[\p{L}\p{N}]/u;
const ESCAPABLE = ['*', '_', '\\', '#'];

function opens(line: string, at: number, token: string): boolean {
  const next = line[at + token.length] ?? ' ';
  if (/\s/.test(next)) return false;
  if (token.startsWith('_') && WORD.test(line[at - 1] ?? ' ')) return false;
  const close = line.indexOf(token, at + token.length + 1);
  return close > 0 && !/\s/.test(line[close - 1]);
}

function closes(line: string, at: number, token: string): boolean {
  return !(token.startsWith('_') && WORD.test(line[at + token.length] ?? ' '));
}

/** The marker at *at* when it opens or closes bold or italic there. */
function toggleAt(line: string, at: number, bold: boolean, italic: boolean): string | undefined {
  const token = MARKER.exec(line.slice(at))?.[1];
  if (!token) return undefined;
  const isOpen = token.length === 2 ? bold : italic;
  const toggles = isOpen ? closes(line, at, token) : opens(line, at, token);
  return toggles ? token : undefined;
}

/** One line's runs; a marker without its partner stays text, `\*` is a literal star. */
export function parseInline(line: string): MdRun[] {
  const runs: MdRun[] = [];
  let bold = false;
  let italic = false;
  let buf = '';
  const flush = () => {
    if (buf) runs.push({ text: buf, ...(bold ? { bold } : {}), ...(italic ? { italic } : {}) });
    buf = '';
  };
  let i = 0;
  while (i < line.length) {
    if (line[i] === '\\' && i === line.length - 1) break; // Markdown's hard break: every newline already breaks.
    if (line[i] === '\\' && ESCAPABLE.includes(line[i + 1])) {
      buf += line[i + 1];
      i += 2;
      continue;
    }
    const token = toggleAt(line, i, bold, italic);
    if (token) {
      flush();
      if (token.length === 2) bold = !bold;
      else italic = !italic;
      i += token.length;
      continue;
    }
    buf += line[i];
    i++;
  }
  flush();
  return runs;
}

/** A heading or list item starting on *raw*, else null. */
function startBlock(raw: string, gap: boolean): MdBlock | null {
  const heading = HEADING.exec(raw);
  if (heading) return { kind: 'heading', level: heading[1].length === 1 ? 1 : 2, lines: [parseInline(raw.slice(heading[0].length).trim())], gap };
  const list = LIST.exec(raw);
  if (!list) return null;
  return { kind: list[1] ? 'bullet' : 'number', ...(list[2] ? { marker: list[2].replace(')', '.') } : {}), lines: [parseInline(raw.slice(list[0].length).trim())], gap };
}

/** The blocks of a multi-line text. */
export function parseSheetMarkdown(text: string | undefined): MdBlock[] {
  const blocks: MdBlock[] = [];
  let gap = false;
  let open: MdBlock | null = null;
  for (const raw of (text ?? '').replace(/\r\n?/g, '\n').split('\n')) {
    if (!raw.trim()) {
      gap = blocks.length > 0;
      open = null;
      continue;
    }
    const blockGap = gap;
    gap = false;
    const started = startBlock(raw, blockGap);
    if (started) {
      blocks.push(started);
      // A heading takes no continuation lines.
      open = started.kind === 'heading' ? null : started;
    } else if (open && (open.kind === 'para' || /^\s/.test(raw))) {
      open.lines.push(parseInline(raw.trim()));
    } else {
      open = { kind: 'para', lines: [parseInline(raw.trim())], gap: blockGap };
      blocks.push(open);
    }
  }
  return blocks;
}

/** The text without Markdown, lines joined by spaces: for labels and single-line fits. */
export function plainSheetText(text: string | undefined): string {
  return parseSheetMarkdown(text)
    .map((b) => [b.kind === 'bullet' ? '•' : b.marker, ...b.lines.map((l) => l.map((r) => r.text).join(''))].filter(Boolean).join(' '))
    .join(' ');
}
