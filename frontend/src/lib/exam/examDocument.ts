/** Pure exam document builders (issue #361): no stores, i18n, repositories or compile calls, so the agent bridge shares them; the account's packages are injected. */

import { DEFAULT_EXAM_TYPE, DEFAULT_EXTRA_NOTES, fillsLastPage, type ExamRecord, type ExerciseRecord, type ExtraNotes } from "#lib/db/schema";
import type { McGroup } from "#lib/db/dbEncryption";
import type { ExamItemRef } from "#lib/exam/examContext";
import { escapeLatex, formatExerciseLatex, formatMcGroupLatex, latexArgument } from "#lib/latex/scoreParser";
import { printedMcOptions } from "#lib/latex/mcOptions";
import { examCourse, printedDatum } from "#lib/utils/examLabel";
import { documentLayers, withPackages, type LatexPackageEntry } from "#lib/latex/packages";
import { printSettingsOf, printsNameLine, type PaperStyle } from "#lib/exam/printLayout";
import { extraSheetCodesLatex, pageCodesLatex } from "#lib/exam/pageCodes";
import { boundVersion, pageCodeLabel } from "#lib/exam/versions";

/** One `\Aufgabe` block of the exam and the exercise ids it scores (several for an MC group); block i is exam position i + 1 (`\thePunkte`). */
export interface ExerciseBlock {
  itemId: string;
  latex: string;
  exerciseIds: string[];
}

/** The LaTeX `\Aufgabe` blocks of an exam in item order (standalone exercises and MC groups). `mcCorrectionHint` prints the correction legend at every MC group and every exercise with answer boxes (issue #192). `latexTitles` (the exam's switch, #470) prints every title as LaTeX; otherwise only exercises with their own switch do. */
export function buildExerciseBlocks(
  examItems: ExamItemRef[],
  exercises: ExerciseRecord[],
  libraryExercises: ExerciseRecord[],
  mcGroups: McGroup[],
  mcCorrectionHint = false,
  latexTitles = false
): ExerciseBlock[] {
  let exerciseCount = 0;
  const blocks: ExerciseBlock[] = [];
  for (const item of examItems) {
    if (item.type === "exercise") {
      const ex = exercises.find((e) => e.id === item.id);
      if (!ex) continue;
      exerciseCount++;
      const title = ex.name || `Aufgabe ${exerciseCount}`;
      const hint = mcCorrectionHint && printedMcOptions(ex.latexBody).length > 0;
      blocks.push({ itemId: item.id, latex: formatExerciseLatex(ex.latexBody, title, ex.id, title, hint, latexTitles || ex.latexTitle === true), exerciseIds: [ex.id] });
    } else {
      const group = mcGroups.find((g) => g.id === item.id);
      if (!group) continue;
      const members = group.memberIds
        .map((id) => libraryExercises.find((e) => e.id === id) || exercises.find((e) => e.id === id))
        .filter((e): e is ExerciseRecord => Boolean(e));
      const latex = formatMcGroupLatex(
        members.map((m) => ({ id: m.id, latexBody: m.latexBody || "", sourceLabel: m.name || group.title })),
        group.title,
        group.scoringText,
        mcCorrectionHint,
        latexTitles
      );
      blocks.push({ itemId: item.id, latex, exerciseIds: members.map((m) => m.id) });
    }
  }
  return blocks;
}

/** The blocks of `buildExerciseBlocks` as one string. `pageBreaks` lists item ids that start on a new page; the first emitted block never does. */
export function buildExerciseInputs(
  examItems: ExamItemRef[],
  exercises: ExerciseRecord[],
  libraryExercises: ExerciseRecord[],
  mcGroups: McGroup[],
  pageBreaks?: readonly string[] | null,
  mcCorrectionHint = false,
  latexTitles = false
): string {
  const breaks = new Set(pageBreaks ?? []);
  return buildExerciseBlocks(examItems, exercises, libraryExercises, mcGroups, mcCorrectionHint, latexTitles)
    .map((b, i) => (i > 0 && breaks.has(b.itemId) ? `\\newpage\n${b.latex}` : b.latex))
    .join("\n\n");
}

/** How the exam prints its header fields and writing space texts: as typed, or LaTeX when the teacher opted in (#470). */
function printedText(exam: Pick<ExamRecord, "latexTitles">): (text: string | undefined | null) => string {
  return exam.latexTitles === true ? latexArgument : escapeLatex;
}

/** Full exam document; header fields print as typed unless the exam's `latexTitles` switch makes them LaTeX (#470), `infoText` is always raw LaTeX and the generated version label always escaped. `options` are the Schulaufgabe.sty options (`sans,punkte[,antworten]`); `accountPackages` is the account's package list (`getAccountPackages()`), merged with the exam's and the exercises' own. The exam's own layout options (`namenszeile`, `schnittecke`) are added here. `fill: false` leaves out the extra pages that fill whole sheets (the Exam step's draft, issue #228); printed sheets, exports and the scan template keep them. */
export function buildExamLatex(
  exam: ExamRecord,
  exerciseInputs: string,
  options: string,
  accountPackages: readonly LatexPackageEntry[],
  { fill = true }: { fill?: boolean } = {}
): string {
  const text = printedText(exam);
  const doc = String.raw`\documentclass[${classOptions(exam)}]{article}
\usepackage[${withExamOptions(options, exam, { fill })}]{sty/Schulaufgabe}${pageCodeDefinitions(exam, options)}
\Info{${exam.infoText || ""}}
\Fach{${text(exam.fach || "Informatik")}}
\Lehrernachname{${text(exam.lehrernachname)}}
\usepackage{fontspec}
\usetikzlibrary{shapes.geometric, arrows}
\neverindent
\WarningsOff
\begin{document}
\Testart{${text(exam.testart || DEFAULT_EXAM_TYPE)}}
\Klasse{${text(examCourse(exam))}}
\Datum{${text(printedDatum(exam.versionDatum ? { ...exam, datum: exam.versionDatum } : exam))}}
\Nr{${text(exam.nr || "1")}}${exam.versionLabel ? `\n\\Gruppe{${escapeLatex(exam.versionLabel)}}` : ""}

${exerciseInputs}
${extraNotesLatex(exam.extraNotes, text)}
\end{document}`;
  return withPackages(doc, documentLayers(accountPackages, exerciseInputs));
}

/** The article class options: the exam's base font size (issue #402), left out at the default 10pt so older exams keep their source and format. */
function classOptions(exam: Pick<ExamRecord, "fontSize">): string {
  const { fontSize } = printSettingsOf(exam);
  return fontSize === 10 ? "a4paper" : `a4paper,${fontSize}pt`;
}

/** The closing `\ExamNotes` rest-of-page area (issues #156, #228), or "" when off; `text` prints heading and note (#470). */
export function extraNotesLatex(notes: ExtraNotes | null | undefined, text: (value: string) => string = escapeLatex): string {
  if (!notes || !fillsLastPage(notes)) return "";
  const clamp = (v: number) => (Number.isFinite(v) ? Math.min(25, Math.max(1, v)) : 1);
  const min = clamp(notes.minHeightCm);
  const max = Math.max(min, clamp(notes.maxHeightCm));
  return `\n\\ExamNotes{${text(notes.title)}}{${text(notes.description ?? "")}}{${min}}{${max}}\n`;
}

type LayoutFields = Pick<ExamRecord, "nameLine" | "pageCodes" | "printLayout" | "printMode" | "stickerSpots" | "paperStyle" | "extraPages" | "digitalGrading" | "resultsQrBox" | "cutCorner" | "foldStrip" | "dottedFields">;

/** The Schulaufgabe.sty option of a writing-paper pattern (issue #228); empty paper sets none. */
const PAPER_OPTION: Record<PaperStyle, string> = { empty: "", squared: "papierkaro", dotted: "papierpunkte", lined: "papierlinien" };

/** Adds the exam's layout switches to the Schulaufgabe.sty options (issue #220). *fill* fills the student sheet up to whole sheets of its print layout with extra pages (issue #228); the solution never gets them, so draft and print share one solution source. */
export function withExamOptions(options: string, layout: LayoutFields, { fill = false }: { fill?: boolean } = {}): string {
  const print = printSettingsOf(layout);
  const filler = fill && !options.split(",").includes("antworten") && "fuellen";
  const booklet = print.layout === "booklet";
  const multiSheet = [print.pageCodes && "seitencode", booklet && "broschuere", filler, PAPER_OPTION[print.paperStyle], print.dottedFields && "karopunkte"];
  // Each scan aid goes on its own (issue #272), its room stays; without corner markers the QR box may stay for anonymous papers.
  const scanAids = [!print.digitalGrading && "ohnemarken", !print.digitalGrading && print.resultsQrBox && "ergebnisqr", !print.cutCorner && "ohneecke", booklet && !print.foldStrip && "ohnefalz"];
  return [options, printsNameLine(print, layout.nameLine) && "namenszeile", ...multiSheet, ...scanAids].filter(Boolean).join(",");
}

/** The student sheet's page codes (lib/exam/pageCodes.ts) and sticker spots (sticker mode only, `stickerPagesOf`); the solution carries neither. */
function pageCodeDefinitions(exam: ExamRecord, options: string): string {
  if (options.split(",").includes("antworten")) return "";
  const print = printSettingsOf(exam);
  let spots = "";
  if (print.mode === "stickers" && print.stickerSpots !== "cover") spots = print.stickerSpots === "a3" ? "a3" : "bogen";
  // Extra pages carry the writing space's heading and note, also when the rest-of-page area is off.
  const notes = exam.extraNotes ?? DEFAULT_EXTRA_NOTES;
  const extra = print.extraPages > 0 && String.raw`\Zusatzseiten{${print.extraPages}}{${printedText(exam)(notes.title)}}{${printedText(exam)(notes.description ?? "")}}`;
  return [print.pageCodes && pageCodesLatex(exam.id, undefined, pageCodeLabel(boundVersion(exam))), spots && String.raw`\Aufkleberseiten{${spots}}`, extra].filter(Boolean).map((line) => `\n${line}`).join("");
}

/** The exam-independent extra sheet (issue #228): one duplex sheet of *paper*, a sticker spot on the front and the code `EXM1:X` on both sides. */
export function extraSheetLatex(paper: PaperStyle): string {
  const options = ["sans", "seitencode", "zusatzblatt", PAPER_OPTION[paper]].filter(Boolean).join(",");
  return String.raw`\documentclass[a4paper]{article}
\usepackage[${options}]{sty/Schulaufgabe}
${extraSheetCodesLatex()}
\usepackage{fontspec}
\begin{document}
\Zusatzblatt
\end{document}`;
}

/** True when the exam contains exercises imported without their code (results-only archive). */
export function examHasWithheldCode(exercises: ExerciseRecord[]): boolean {
  return exercises.some((ex) => ex.codeWithheld);
}

/** What the exam's two sheets are built from. */
export interface ExamDocumentInput {
  exam: ExamRecord;
  exercises: ExerciseRecord[];
  libraryExercises: ExerciseRecord[];
  mcGroups: McGroup[];
  examItems: ExamItemRef[];
}

/** Both LaTeX sheets of an exam; `draft` leaves out the filling extra pages (issue #228). Check `examHasWithheldCode` first. */
export function examLatexSources(
  { exam, exercises, libraryExercises, mcGroups, examItems }: ExamDocumentInput,
  accountPackages: readonly LatexPackageEntry[],
  draft = false
): { angabeTex: string; loesungTex: string } {
  const inputs = buildExerciseInputs(examItems, exercises, libraryExercises, mcGroups, exam.pageBreaks, exam.mcCorrectionHint, exam.latexTitles === true);
  return {
    angabeTex: buildExamLatex(exam, inputs, "sans,punkte", accountPackages, { fill: !draft }),
    loesungTex: buildExamLatex(exam, inputs, "sans,punkte,antworten", accountPackages),
  };
}
