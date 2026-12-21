import { describe, expect, it } from 'vitest';
import { documentLog, FORMAT_LINE_SHIFT, formatKey, splitPreamble, withFormat } from '../src/lib/latex/engine/format';

describe('formatKey (#470)', () => {
  it('names a new format when only the XeTeX build changes', async () => {
    const before = await formatKey('tl-2026', 'xetex-sum-a', 'assets', '\\documentclass{article}');
    expect(await formatKey('tl-2026', 'xetex-sum-a', 'assets', '\\documentclass{article}')).toBe(before);
    expect(await formatKey('tl-2026', 'xetex-sum-b', 'assets', '\\documentclass{article}')).not.toBe(before);
  });
});

describe('documentLog (#470)', () => {
  // Regression: with a format TeX reads the wrapped main.tex, so `l.<n>` pointed FORMAT_LINE_SHIFT lines past the document's line and lost its exercise label.
  it('numbers error lines as in the document sent', () => {
    const doc = '\\documentclass{article}\n\\usepackage[sans]{sty/Schulaufgabe}\n\\begin{document}\nok\n\\oops\n\\end{document}';
    const [head, rest] = splitPreamble(doc)!;
    const readAt = withFormat(head, rest).split('\n').indexOf('\\oops') + 1;
    const sentAt = doc.split('\n').indexOf('\\oops') + 1;
    const log = `! Undefined control sequence.\nl.${readAt} \\oops\nl.2 in a package`;
    const fixed = documentLog(log, FORMAT_LINE_SHIFT, withFormat(head, rest));
    expect(fixed).toContain(`l.${sentAt} \\oops`);
    expect(fixed.endsWith('l.2 in a package')).toBe(true);
    expect(documentLog(log, 0, withFormat(head, rest))).toBe(log);
  });

  // Regression: an error on line 20 of an \input-ed resource was shifted to l.16 as if it were in main.tex.
  it('keeps the line numbers TeX reports for other files', () => {
    const doc = `\\documentclass{article}\n\\usepackage[sans]{sty/Schulaufgabe}\n\\begin{document}\n${'x\n'.repeat(30)}\\end{document}`;
    const [head, rest] = splitPreamble(doc)!;
    const log = '(./aufgabe.tex\n! Undefined control sequence.\nl.20 \\undefinedmacro';
    expect(documentLog(log, FORMAT_LINE_SHIFT, withFormat(head, rest))).toBe(log);
  });
});
