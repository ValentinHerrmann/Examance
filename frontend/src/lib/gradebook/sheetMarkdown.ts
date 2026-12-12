/** The small Markdown subset of criterion-sheet texts (issue #387): **bold**, *italic*, line breaks, blank-line paragraphs, "- " and "1. " lists. Pure; drawn by `rubricPdf.ts` and `components/rubrics/SheetMarkdown.svelte`. */

export interface MdRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
}

/** A paragraph or one list item; *lines* are its hard line breaks, *gap* a blank line before it. */
export interface MdBlock {
  kind: 'para' | 'bullet' | 'number';
  /** The number as typed ("3."), for numbered items. */
  marker?: string;
  lines: MdRun[][];
  gap: boolean;
}

const LIST = /^ {0,3}(?:([-*•])|(\d{1,3}[.)]))[ \t]/;
const MARKER = /^(\*\*|__|\*|_)/;
const WORD = /[\p{L}\p{N}]/u;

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
    if (line[i] === '\\' && '*_\\'.includes(line[i + 1] ?? '')) {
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
    const list = LIST.exec(raw);
    if (list) {
      const rest = raw.slice(list[0].length).trim();
      open = { kind: list[1] ? 'bullet' : 'number', ...(list[2] ? { marker: list[2].replace(')', '.') } : {}), lines: [parseInline(rest)], gap };
      blocks.push(open);
    } else if (open && (open.kind === 'para' || /^\s/.test(raw))) {
      open.lines.push(parseInline(raw.trim()));
    } else {
      open = { kind: 'para', lines: [parseInline(raw.trim())], gap };
      blocks.push(open);
    }
    gap = false;
  }
  return blocks;
}

/** The text without Markdown, lines joined by spaces: for labels and single-line fits. */
export function plainSheetText(text: string | undefined): string {
  return parseSheetMarkdown(text)
    .map((b) => [b.kind === 'bullet' ? '•' : b.marker, ...b.lines.map((l) => l.map((r) => r.text).join(''))].filter(Boolean).join(' '))
    .join(' ');
}
