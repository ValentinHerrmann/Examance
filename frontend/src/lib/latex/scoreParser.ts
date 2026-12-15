/** Parses an exercise's max_points from its LaTeX: a fixed score (`\begin{Aufgabe}[N]` or `\FestePunkte{N}`) wins; else \BE and \Lmulti +1, \hBE +0.5, \qBE +0.25, with part exercises contributing their own fixed scores (see exerciseStructure.ts). */

import { usesAlphaLabels } from "#lib/grading/mcGroupLabels";
import { parseExerciseStructure } from "#lib/latex/exerciseStructure";
import { markSource } from "#lib/latex/sourceMap";

/** The LaTeX's score; null without LaTeX, so callers fall back to the stored maximum with `??` and a fixed 0 stays 0. */
export function parseExerciseScore(latex: string | null | undefined): number | null {
  if (!latex) return null;
  return parseExerciseStructure(latex).score;
}

/** Points of one exercise: the LaTeX score wins, the stored maximum is the fallback. */
export function variantPoints(ex: { latexBody?: string | null; maxPoints?: number | null }): number {
  return parseExerciseScore(ex.latexBody) ?? ex.maxPoints ?? 0;
}

const TEX_ESCAPE_MAP: Record<string, string> = {
  "\\": String.raw`\textbackslash{}`,
  "&": String.raw`\&`,
  "%": String.raw`\%`,
  "$": String.raw`\$`,
  "#": String.raw`\#`,
  "_": String.raw`\_`,
  "{": String.raw`\{`,
  "}": String.raw`\}`,
  "~": String.raw`\textasciitilde{}`,
  "^": String.raw`\textasciicircum{}`
};

/** Escapes LaTeX special characters in plain text (generated labels, and titles and header fields unless the teacher opted into LaTeX, #470) before interpolating it into a command argument. Do NOT use on fields that are raw LaTeX by design (latexBody, MC options, scoring text). */
export function escapeLatex(text: string | undefined | null): string {
  if (!text) return "";
  return text.replace(/[\\&%$#_{}~^]/g, (ch) => TEX_ESCAPE_MAP[ch] ?? ch);
}

const BARE_PERCENT = /(?<!\\)((?:\\\\)*)%/g;

/** Scans teacher LaTeX for use as one macro argument; null when it cannot be written safely (unbalanced braces, a trailing backslash). */
function scanLatexArgument(text: string): string | null {
  if (/(?<!\\)(?:\\\\)*\\$/.test(text)) return null;
  const lines = text.split("\n");
  const last = lines.length - 1;
  // Earlier lines keep their comments (they end at the line break); a comment on the last line would eat the closing brace.
  lines[last] = lines[last].replace(BARE_PERCENT, "$1\\%");
  let depth = 0;
  for (const line of lines) {
    const code = line.replace(/\\./g, "").split("%")[0];
    for (const ch of code) {
      if (ch === "{") depth++;
      else if (ch === "}" && --depth < 0) return null;
    }
  }
  return depth === 0 ? lines.join("\n") : null;
}

/** Teacher LaTeX (MC options, scoring text, #417; titles and header fields when opted in, #470) as one macro argument: written as is, but a `%` on the last line is escaped (that comment would swallow the closing brace), and unbalanced braces or a trailing backslash fall back to escaping everything, so the block the OMR capture reads stays intact. */
export function latexArgument(text: string | undefined | null): string {
  if (!text) return "";
  return scanLatexArgument(text) ?? escapeLatex(text);
}

/** Whether `latexArgument` falls back to printing *text* literally; the editors warn about it. */
export function latexArgumentFallback(text: string | undefined | null): boolean {
  return !!text && scanLatexArgument(text) === null;
}

const TEX_UNESCAPE_MAP: Record<string, string> = Object.fromEntries(
  Object.entries(TEX_ESCAPE_MAP).map(([ch, seq]) => [seq, ch])
);

/** Display-only inverse of `escapeLatex` for read-only views of option LaTeX (`\\%` shows as `%`). One pass, so `\\textbackslash{}\\%` comes back as `\\%`. */
export function unescapeLatex(text: string | undefined | null): string {
  if (!text) return "";
  return text.replace(
    /\\(?:textbackslash|textasciitilde|textasciicircum)\{\}|\\[&%$#_{}]/g,
    (seq) => TEX_UNESCAPE_MAP[seq] ?? seq
  );
}

/** The compact correction legend of `Loesung.sty` (issue #192), printed at the start of an MC task. */
export const MC_CORRECTION_HINT = "\\McKorrekturHinweis\n";

/** Ensures LaTeX content is wrapped in \begin{Aufgabe}{<title>} ... \end{Aufgabe}, adding whichever is missing. With `exerciseId`, an inert `\OmrExercise{<id>}` call (see Loesung.sty) is injected before the body so OMR template capture can map bubbles back to exerciseId without changing the stored latexBody (see mcOptions.ts). With `sourceLabel`, the body is wrapped in source markers so compile errors name it (sourceMap.ts). `correctionHint` prints the MC correction legend after the title (issue #192); skipped when the body opens its own `Aufgabe`. `latexTitle` prints the title as LaTeX, else as typed (#470). */
export function formatExerciseLatex(
  latexBody: string | undefined | null,
  title: string,
  exerciseId?: string,
  sourceLabel?: string,
  correctionHint = false,
  latexTitle = false
): string {
  const raw = latexBody || "";
  const hint = correctionHint && !raw.includes(String.raw`\begin{Aufgabe}`) ? MC_CORRECTION_HINT : "";
  const lead = hint + (exerciseId ? `\\OmrExercise{${exerciseId}}\n` : "");
  // The suffix follows the unmarked body, so the stripped document equals the unmarked one.
  const plain = lead + raw;
  const body = sourceLabel === undefined ? plain : lead + markSource(raw, sourceLabel, exerciseId);
  let prefix = "";
  let suffix = "";

  if (!raw.includes(String.raw`\begin{Aufgabe}`)) {
    prefix = `\\begin{Aufgabe}{${(latexTitle ? latexArgument : escapeLatex)(title)}}\n`;
  }
  if (!raw.includes(String.raw`\end{Aufgabe}`)) {
    if (plain.length > 0 && !plain.endsWith("\n")) {
      suffix = "\n\\end{Aufgabe}";
    } else {
      suffix = String.raw`\end{Aufgabe}`;
    }
  }

  return `${prefix}${body}${suffix}`;
}

export interface McGroupMember {
  id: string;
  latexBody: string;
  /** Names the member in compile errors (see formatExerciseLatex). */
  sourceLabel?: string;
}

/** Formats MC sub-exercise bodies into one \begin{Aufgabe} block with enumerate[label=\alph*)], or \arabic*) past 26 members (mirrors mcSubLabel in #lib/grading/mcGroupLabels). Each member gets `\OmrExercise{<id>}` (see formatExerciseLatex); grading/statistics still key on exerciseId, the group is layout-only. `correctionHint` adds the MC correction legend under the instruction (issue #192); `latexTitle` prints the group title as LaTeX, else as typed (#470). */
export function formatMcGroupLatex(
  members: McGroupMember[],
  groupTitle: string,
  scoringText: string,
  correctionHint = false,
  latexTitle = false
): string {
  const items = members
    .map((m) => `\\item \\OmrExercise{${m.id}}\n${m.sourceLabel === undefined ? m.latexBody : markSource(m.latexBody, m.sourceLabel, m.id)}`)
    .join("\n");
  return (
    String.raw`\begin{Aufgabe}{${(latexTitle ? latexArgument : escapeLatex)(groupTitle)}}` +
    ` Kreuze jeweils die korrekten Lösungen an. Mehrere können, mind. eine ist jeweils richtig.` +
    ` Für falsch gesetzte Kreuze werden Punkte abgezogen (pro Teilaufgabe immer $\\geq 0$ Punkte)\n\n` +
    (correctionHint ? MC_CORRECTION_HINT : "") +
    `\\begin{enumerate}[label=\\${usesAlphaLabels(members.length) ? "alph" : "arabic"}*)]\n` +
    `${items}\n` +
    `\\end{enumerate}\n\n` +
    `\\LoesungLeer{${latexArgument(scoringText)}}{0pt}\n` +
    String.raw`\end{Aufgabe}`
  );
}
