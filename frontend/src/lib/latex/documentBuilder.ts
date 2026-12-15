/** Pure exercise document builders (issue #361): no stores, repositories or compile calls, so the agent bridge shares them; inputs such as the account's packages are injected. */

import { formatExerciseLatex } from "#lib/latex/scoreParser";
import { documentBody, documentLayers, withPackages, type LatexPackageEntry } from "#lib/latex/packages";

/** The standalone exercise preamble; `extraOpts` are the `Schulaufgabe` options. */
export const getPreamble = (extraOpts: string) => String.raw`\documentclass[a4paper]{article}
\usepackage[${extraOpts}]{sty/Schulaufgabe}
\usepackage{bbding}
\usepackage{pifont}
\usepackage{fontspec}
\usepackage{framed}
\usepackage{enumitem}
\usetikzlibrary{shapes.geometric, arrows}
\neverindent
\WarningsOff
\renewcommand{\Namenszeile}{}
\AtBeginDocument{
  \pagestyle{empty}
  \thispagestyle{empty}
  \lhead{}
  \chead{}
  \rhead{}
  \lfoot{}
  \cfoot{}
  \rfoot{}
}`;

export interface ExerciseDocumentOptions {
  solution: boolean;
  /** The account's package list (`getAccountPackages()`), merged with the exercises' own. */
  accountPackages: readonly LatexPackageEntry[];
  extraPreamble?: string;
  /** The exercise bodies when `content` only `\input`s them, so their package lines still count. */
  packageSource?: string;
  /** Without corner markers and cut corner, so the page holds only the exercise (the grading view's sample solution, issue #237). */
  bare?: boolean;
}

/** One standalone XeLaTeX document around already-wrapped exercise LaTeX (preview, PDFs, group export). */
export function buildExerciseDocument(
  content: string,
  { solution, accountPackages, extraPreamble = "", packageSource, bare = false }: ExerciseDocumentOptions
): string {
  const preamble = getPreamble(["sans", solution && "antworten", bare && "ohnemarken,ohneecke"].filter(Boolean).join(","));
  const extra = extraPreamble ? `${extraPreamble}\n` : "";
  const doc = `${preamble}\n\\setboolean{Antworten}{${solution}}\n${extra}\\begin{document}\n\\leavevmode\\par\n${content}\n\\end{document}`;
  return withPackages(doc, documentLayers(accountPackages, packageSource ?? documentBody(doc)));
}

const SLOT = "\u0001";

/** Wraps `reference` (e.g. `\input{...}`) exactly as `formatExerciseLatex` would wrap `body`; `latexTitle` as there (#470). */
export function wrapExerciseReference(body: string, name: string, reference: string, latexTitle = false): string {
  const wrapped = formatExerciseLatex(body + SLOT, name, undefined, undefined, false, latexTitle);
  const slot = wrapped.indexOf(SLOT);
  return wrapped.slice(0, slot - body.length) + reference + wrapped.slice(slot + 1);
}

/** Both standalone documents of one exercise around its raw body; `accountPackages` comes from the caller, `latexTitle` prints the title as LaTeX (#470). */
export function exerciseSources(
  rawName: string,
  latexBody: string,
  accountPackages: readonly LatexPackageEntry[],
  latexTitle = false
): { name: string; angabeTex: string; loesungTex: string; bareLoesungTex: string } {
  const name = rawName || "Aufgabe";
  const body = formatExerciseLatex(latexBody, name, undefined, name, false, latexTitle);
  return {
    name,
    angabeTex: buildExerciseDocument(body, { solution: false, accountPackages }),
    loesungTex: buildExerciseDocument(body, { solution: true, accountPackages }),
    bareLoesungTex: buildExerciseDocument(body, { solution: true, accountPackages, bare: true }),
  };
}
