import { describe, it, expect, vi } from 'vitest';
import { buildMcOptionsLatex, mapComments, parseMcOptions, printedMcOptions } from '../src/lib/latex/mcOptions';
import { escapeLatex, latexArgument, latexArgumentFallback, unescapeLatex } from '../src/lib/latex/scoreParser';
import { normalizeMcExercise } from '../src/lib/grading/mcExerciseHash';
import type { ExerciseRecord } from '../src/lib/db/schema';
import { randomStrings, timeMs } from './helpers/randomStrings';

// normalizeMcExercise is pure; keep the module's DB loaders out of the test.
vi.mock('../src/lib/db/dbEncryption', () => ({
  loadExamExercisesEncrypted: vi.fn(),
  loadExercisesEncrypted: vi.fn(),
  loadLocalMcGroups: vi.fn(),
}));

const THREE_OPTIONS = `b) Was ist richtig?

\\LoesungMulti[3]{
  \\Lmulti{richtig}
  \\multi{falsch}
  \\Lmulti{auch richtig}
}`;

describe('parseMcOptions', () => {
  it('reads every option in printed order, independent of the column count', () => {
    const one = parseMcOptions(THREE_OPTIONS.replace('[3]', '[1]'));
    expect(one.options).toEqual([
      { text: 'richtig', correct: true, source: '{richtig}' },
      { text: 'falsch', correct: false, source: '{falsch}' },
      { text: 'auch richtig', correct: true, source: '{auch richtig}' },
    ]);
    expect(one.columns).toBe(1);
    expect(parseMcOptions(THREE_OPTIONS.replace('[3]', '[2]')).options).toHaveLength(3);
    expect(parseMcOptions(THREE_OPTIONS).columns).toBeNull();
  });

  it('accepts \\LoesungMulti without a column count (Loesung.sty defaults to 2)', () => {
    const parsed = parseMcOptions('Frage\n\\LoesungMulti{\\multi{a}\\Lmulti{b}\\multi{c}}');
    expect(parsed.options.map((o) => o.text)).toEqual(['a', 'b', 'c']);
    expect(parsed.columns).toBe(2);
    expect(parsed.questionText).toBe('Frage');
  });

  it('keeps nested braces inside an option and shows its LaTeX as written (#417)', () => {
    const parsed = parseMcOptions('\\LoesungMulti[2]{\\Lmulti{\\textbf{fett} 50\\%}\\multi{a\\_b}}');
    expect(parsed.options).toEqual([
      { text: String.raw`\textbf{fett} 50\%`, correct: true, source: String.raw`{\textbf{fett} 50\%}` },
      { text: String.raw`a\_b`, correct: false, source: String.raw`{a\_b}` },
    ]);
  });

  it('round-trips LaTeX written by buildMcOptionsLatex', () => {
    const options = [
      { text: String.raw`$\geq 0$ und 50\% \& mehr`, correct: true },
      { text: String.raw`\textbf{x} {y}`, correct: false },
    ];
    expect(parseMcOptions(buildMcOptionsLatex('Frage', options)).options.map(({ text, correct }) => ({ text, correct }))).toEqual(options);
  });

  it('keeps the question as LaTeX: rebuilding never escapes it again', () => {
    const body = String.raw`Berechne $x^2$ für 50\% der \textbf{Fälle} & mehr.

\LoesungMulti[2]{
  \Lmulti{ja}
  \multi{nein}
}`;
    let rebuilt = body;
    for (let i = 0; i < 3; i++) {
      const p = parseMcOptions(rebuilt);
      rebuilt = buildMcOptionsLatex(p.questionText, p.options, p.columns, p.trailingText);
    }
    expect(rebuilt).toBe(body);
  });

  it('writes untouched options back as they were, edited ones as LaTeX with a bare % escaped', () => {
    const parsed = parseMcOptions(String.raw`Frage
\LoesungMulti[2]{\Lmulti{$x^2$}\multi{\textbf{a}}}`);
    const options = [{ ...parsed.options[0], correct: false }, { ...parsed.options[1], text: '50% neu' }];
    const rebuilt = buildMcOptionsLatex(parsed.questionText, options);
    expect(rebuilt).toContain(String.raw`\multi{$x^2$}`);
    expect(rebuilt).toContain(String.raw`\multi{50\% neu}`);
  });

  it('keeps text after the block and ignores braces in comments', () => {
    const body = String.raw`Frage
\LoesungMulti[2]{
  \multi{a} % } kein Ende
  \Lmulti{b}
}
\Loesung{Weil b.}`;
    const parsed = parseMcOptions(body);
    expect(parsed.options.map((o) => o.text)).toEqual(['a', 'b']);
    expect(parsed.trailingText).toBe(String.raw`\Loesung{Weil b.}`);
    const rebuilt = buildMcOptionsLatex(parsed.questionText, parsed.options, parsed.columns, parsed.trailingText);
    expect(rebuilt.endsWith(String.raw`}
\Loesung{Weil b.}`)).toBe(true);
  });

  it('keeps the scope of a leading group when it writes an untouched option back', () => {
    const parsed = parseMcOptions(String.raw`\LoesungMulti[2]{\multi{\color{red}falsch} weil x
\Lmulti{B}}`);
    expect(parsed.options[0].text).toBe(String.raw`\color{red}falsch weil x`);
    const rebuilt = buildMcOptionsLatex('Frage', [parsed.options[0], { ...parsed.options[1], correct: false }]);
    expect(rebuilt).toContain(String.raw`\multi{{\color{red}falsch} weil x}`);
    expect(rebuilt).toContain(String.raw`\multi{B}`);
  });

  it('flags a block that never closes instead of treating it as question text to rebuild', () => {
    const parsed = parseMcOptions(String.raw`Frage
\LoesungMulti[2]{
  \multi{10%}
  \Lmulti{B}
}`);
    expect(parsed.malformed).toBe(true);
    expect(parsed.options).toEqual([]);
    expect(parseMcOptions('Freitext').malformed).toBe(false);
    expect(parseMcOptions(THREE_OPTIONS).malformed).toBe(false);
  });

  it('returns no options without a \\LoesungMulti block', () => {
    expect(parseMcOptions('Freitext').options).toEqual([]);
  });
});

describe('printedMcOptions', () => {
  it('counts every box of the body, including one outside \\LoesungMulti', () => {
    const body = '\\begin{description}\\multi{a}\\Lmulti{b}\\end{description}';
    expect(printedMcOptions(body).map((o) => o.text)).toEqual(['a', 'b']);
  });

  it('ignores commented-out options and other control words', () => {
    const body = `\\begin{multicols}{2}\\LoesungMulti[2]{
  \\multi{a}
  % \\Lmulti{entfernt}
  \\Lmulti{b} % Kommentar
  \\multi{100\\% sicher}
}\\end{multicols}`;
    expect(printedMcOptions(body)).toEqual([
      { text: 'a', correct: false },
      { text: 'b', correct: true },
      { text: String.raw`100\% sicher`, correct: false },
    ]);
  });

  it('reads options written without braces up to the next option or the group end', () => {
    const body = '\\LoesungMulti[2]{\\multi erste Antwort \\Lmulti zweite}\n\\end{Aufgabe}';
    expect(printedMcOptions(body)).toEqual([
      { text: 'erste Antwort', correct: false },
      { text: 'zweite', correct: true },
    ]);
  });

  it('treats a brace group after \\multi as part of the item text, not as its argument', () => {
    const body = '\\LoesungMulti[2]{\n  \\multi{} Ja\n  \\Lmulti{A} (2 P.)\n  \\multi{\\textbf{x}} y\n}';
    expect(printedMcOptions(body)).toEqual([
      { text: 'Ja', correct: false },
      { text: 'A (2 P.)', correct: true },
      { text: '\\textbf{x} y', correct: false },
    ]);
  });

  it('keeps an environment inside an unbraced option', () => {
    const body = '\\multi $\\begin{pmatrix}1\\end{pmatrix}$ \\Lmulti zwei\n\\end{description}';
    expect(printedMcOptions(body).map((o) => o.text)).toEqual(['$\\begin{pmatrix}1\\end{pmatrix}$', 'zwei']);
  });

  it('is empty for missing or empty bodies', () => {
    expect(printedMcOptions(undefined)).toEqual([]);
    expect(printedMcOptions('')).toEqual([]);
  });
});

describe('latexArgument', () => {
  it('keeps LaTeX, escapes only a bare % and falls back to escaping on unbalanced braces (#417)', () => {
    expect(latexArgument(String.raw`immer $\geq$0BE`)).toBe(String.raw`immer $\geq$0BE`);
    expect(latexArgument(String.raw`50% und 50\% und \\%`)).toBe(String.raw`50\% und 50\% und \\\%`);
    expect(latexArgument('a } b')).toBe(escapeLatex('a } b'));
    expect(latexArgument(String.raw`\{ ok`)).toBe(String.raw`\{ ok`);
  });

  it('falls back on a trailing backslash, which would escape the closing brace', () => {
    expect(latexArgument('C:\\')).toBe(escapeLatex('C:\\'));
    expect(latexArgumentFallback('C:\\')).toBe(true);
    expect(latexArgumentFallback(String.raw`a\\`)).toBe(false);
  });

  it('keeps comments on earlier lines, escapes a % only on the last line', () => {
    const text = '% intern {\nimmer $\\geq$0BE, 50%';
    expect(latexArgument(text)).toBe('% intern {\nimmer $\\geq$0BE, 50\\%');
    expect(latexArgumentFallback(text)).toBe(false);
  });
});

describe('unescapeLatex', () => {
  it('inverts escapeLatex in one pass, for read-only views', () => {
    const text = '\\% 50% a_b {x} ~ ^ $ # &';
    expect(unescapeLatex(escapeLatex(text))).toBe(text);
  });
});

describe('normalizeMcExercise', () => {
  const base: ExerciseRecord = {
    id: 'ex-1',
    title: 'Vie Auswahl',
    latexBody: THREE_OPTIONS,
    maxPoints: 2,
    penalty: 1,
    questionType: 'mc',
    // Stale stored copy, e.g. inherited by a new variant from its base exercise.
    options: ['richtig', 'falsch'],
    correctAnswers: { options: ['richtig', 'falsch'], correct: [0] } as unknown as number[],
  };

  it('takes options and answer key from the printed LaTeX over a stale stored copy', () => {
    const normalized = normalizeMcExercise(base);
    expect(normalized.options).toEqual(['richtig', 'falsch', 'auch richtig']);
    expect(normalized.correctAnswers).toEqual([0, 2]);
  });

  it('falls back to the stored answer key when the LaTeX has no options', () => {
    const normalized = normalizeMcExercise({ ...base, latexBody: '' });
    expect(normalized.options).toEqual(['richtig', 'falsch']);
    expect(normalized.correctAnswers).toEqual([0]);
  });

  it('leaves free-text exercises alone', () => {
    const freeText: ExerciseRecord = { ...base, questionType: 'free_text' };
    expect(normalizeMcExercise(freeText)).toBe(freeText);
  });
});

describe('mapComments matches the former comment regex (SonarCloud S8786)', () => {
  const LEGACY = /(^|[^\\])((?:\\\\)*)%.*$/gm; // NOSONAR: the old regex is the oracle
  const pieces = ['%', '\\', '\\\\', 'a', ' ', '\n', '\r', ' ', '\\%', '{'];

  it('removes and blanks exactly what the regex did', () => {
    for (const s of randomStrings(pieces, 4000, 12, 3)) {
      expect(mapComments(s, () => '')).toBe(s.replace(LEGACY, '$1$2'));
      expect(mapComments(s, (c) => ' '.repeat(c.length))).toBe(
        s.replaceAll(LEGACY, (m: string, pre: string, slashes: string) => pre + slashes + ' '.repeat(m.length - pre.length - slashes.length)),
      );
    }
  });

  it('stays linear on long backslash runs', () => {
    const input = '\\'.repeat(100_000) + 'x';
    expect(timeMs(() => mapComments(input, () => ''))).toBeLessThan(200);
  });
});
