import { DEFAULT_EXTRA_NOTES, fillsLastPage, type ExamRecord, type ExerciseRecord, type ExtraNotes } from "#lib/db/schema";
import type { McGroup } from "#lib/db/dbEncryption";
import { compileWithCache, getCachedFor, hasCompiledSlot, type CachedCompileEntry } from "#lib/latex/compileCache";
import type { CompileResult } from "#lib/latex/compiler";
import { escapeLatex, formatExerciseLatex, formatMcGroupLatex } from "#lib/latex/scoreParser";
import { printedMcOptions } from "#lib/latex/mcOptions";
import type { ExamItemRef } from "#lib/grading/omrTemplatePrep";
import { exerciseResourceRepository } from "#lib/repositories/exerciseResourceRepository";
import { resolveCompileLogo, type CompileLogo } from "#lib/latex/logo";
import type { LatexResourceFile } from "#lib/latex/resources";
import { effectiveLatexCompilation } from "#lib/stores/capabilities";
import { examCourse, printedDatum } from "#lib/utils/examLabel";
import { documentLayers, withPackages, type LatexPackageEntry } from "#lib/latex/packages";
import { getAccountPackages } from "#lib/latex/packageSettings";
import { translate } from "#lib/i18n";
import { printSettingsOf, printsNameLine, type PaperStyle } from "#lib/exam/printLayout";
import { extraSheetCodesLatex, pageCodesLatex } from "#lib/exam/pageCodes";
import { boundVersion, examCacheId, pageCodeLabel } from "#lib/exam/versions";

/** One `\Aufgabe` block of the exam and the exercise ids it scores (several for an MC group); block i is exam position i + 1 (`\thePunkte`). */
export interface ExerciseBlock {
  itemId: string;
  latex: string;
  exerciseIds: string[];
}

/** The LaTeX `\Aufgabe` blocks of an exam in item order (standalone exercises and MC groups). `mcCorrectionHint` prints the correction legend at every MC group and every exercise with answer boxes (issue #192). */
export function buildExerciseBlocks(
  examItems: ExamItemRef[],
  exercises: ExerciseRecord[],
  libraryExercises: ExerciseRecord[],
  mcGroups: McGroup[],
  mcCorrectionHint = false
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
      blocks.push({ itemId: item.id, latex: formatExerciseLatex(ex.latexBody, title, ex.id, title, hint), exerciseIds: [ex.id] });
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
        mcCorrectionHint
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
  mcCorrectionHint = false
): string {
  const breaks = new Set(pageBreaks ?? []);
  return buildExerciseBlocks(examItems, exercises, libraryExercises, mcGroups, mcCorrectionHint)
    .map((b, i) => (i > 0 && breaks.has(b.itemId) ? `\\newpage\n${b.latex}` : b.latex))
    .join("\n\n");
}

/** Resource files of every exercise in the exam, for the compiler. Files are written flat, so same-name different files conflict; mergeResources() (lib/latex/resources.ts) raises it before compiling. The server engine loads its own rows and only gets exercise ids, unless `needBytes` (local engine, raw export) asks for every file's bytes. */
export async function collectExamResources(
  examItems: ExamItemRef[],
  exercises: ExerciseRecord[],
  libraryExercises: ExerciseRecord[],
  mcGroups: McGroup[],
  sessionKey: CryptoKey | null,
  needBytes = effectiveLatexCompilation() === "local"
) {
  const owners: { id: string; label?: string }[] = [];
  let exerciseCount = 0;
  for (const item of examItems) {
    if (item.type === "exercise") {
      const ex = exercises.find((e) => e.id === item.id);
      if (ex) owners.push({ id: ex.id, label: ex.name || `Aufgabe ${++exerciseCount}` });
    } else {
      const group = mcGroups.find((g) => g.id === item.id);
      for (const memberId of group?.memberIds ?? []) {
        const member =
          libraryExercises.find((e) => e.id === memberId) || exercises.find((e) => e.id === memberId);
        if (member) owners.push({ id: member.id, label: member.name || group?.title });
      }
    }
  }
  return exerciseResourceRepository.collectForCompile(owners, sessionKey, needBytes);
}

/** Full exam document. `options` are the Schulaufgabe.sty options (`sans,punkte[,antworten]`); `accountPackages` is the account's package list (`getAccountPackages()`), merged with the exam's and the exercises' own. The exam's own layout options (`namenszeile`, `schnittecke`) are added here. `fill: false` leaves out the extra pages that fill whole sheets (the Exam step's draft, issue #228); printed sheets, exports and the scan template keep them. */
export function buildExamLatex(
  exam: ExamRecord,
  exerciseInputs: string,
  options: string,
  accountPackages: readonly LatexPackageEntry[],
  { fill = true }: { fill?: boolean } = {}
): string {
  const doc = String.raw`\documentclass[a4paper]{article}
\usepackage[${withExamOptions(options, exam, { fill })}]{sty/Schulaufgabe}${pageCodeDefinitions(exam, options)}
\Info{${exam.infoText || ""}}
\Fach{${exam.fach || "Informatik"}}
\Lehrernachname{${exam.lehrernachname || ""}}
\usepackage{fontspec}
\usetikzlibrary{shapes.geometric, arrows}
\neverindent
\WarningsOff
\begin{document}
\Testart{${exam.testart || "Kurzarbeit"}}
\Klasse{${examCourse(exam)}}
\Datum{${printedDatum(exam.versionDatum ? { ...exam, datum: exam.versionDatum } : exam)}}
\Nr{${exam.nr || "1"}}${exam.versionLabel ? `\n\\Gruppe{${escapeLatex(exam.versionLabel)}}` : ""}

${exerciseInputs}
${extraNotesLatex(exam.extraNotes)}
\end{document}`;
  return withPackages(doc, documentLayers(accountPackages, exerciseInputs));
}

/** The closing `\ExamNotes` rest-of-page area (issues #156, #228), or "" when off. */
export function extraNotesLatex(notes: ExtraNotes | null | undefined): string {
  if (!notes || !fillsLastPage(notes)) return "";
  const clamp = (v: number) => (Number.isFinite(v) ? Math.min(25, Math.max(1, v)) : 1);
  const min = clamp(notes.minHeightCm);
  const max = Math.max(min, clamp(notes.maxHeightCm));
  return `\n\\ExamNotes{${escapeLatex(notes.title)}}{${escapeLatex(notes.description ?? "")}}{${min}}{${max}}\n`;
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
  const extra = print.extraPages > 0 && String.raw`\Zusatzseiten{${print.extraPages}}{${escapeLatex(notes.title)}}{${escapeLatex(notes.description ?? "")}}`;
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

/** Compiles the extra sheet into the compile cache; it has no exam content, so the cache keys on the paper alone. */
export function compileExtraSheet(paper: PaperStyle, onStatus?: (status: string) => void): Promise<CompileResult> {
  const useLocal = effectiveLatexCompilation() === "local";
  return compileWithCache({ kind: "extra-sheet", id: paper, variant: "angabe" }, extraSheetLatex(paper), useLocal, onStatus, {});
}

/** What the sheet builders read: the exam's sources and the session key. */
type ExamSourceInput = Pick<ExamPreviewInput, "exam" | "exercises" | "libraryExercises" | "mcGroups" | "examItems" | "key">;

export interface ExamPreviewInput {
  exam: ExamRecord;
  exercises: ExerciseRecord[];
  libraryExercises: ExerciseRecord[];
  mcGroups: McGroup[];
  examItems: ExamItemRef[];
  key: CryptoKey | null;
  onStatus?: (status: string) => void;
  /** Called as soon as the Angabe is ready, before the Lösung compile starts. */
  onAngabe?: (angabe: CompileResult) => void;
  /** False skips the Lösung (the Print step without a solution, issue #220); default true. */
  solution?: boolean;
  /** The Exam step's draft: the task sheet without the extra pages that fill whole sheets, in its own cache slot (issue #228). */
  draft?: boolean;
}

export interface ExamPreviewResult {
  angabe: CompileResult;
  /** Null only when `solution: false` asked to skip it. */
  loesung: CompileResult | null;
  missingGraphics: string[];
}

/** True when the exam contains exercises imported without their code (results-only archive). */
export function examHasWithheldCode(exercises: ExerciseRecord[]): boolean {
  return exercises.some((ex) => ex.codeWithheld);
}

/** Everything a compile of the exam needs: both LaTeX sources, the resource files and the logo. */
export interface ExamSources {
  angabeTex: string;
  loesungTex: string;
  resources: LatexResourceFile[];
  resourceExerciseIds: string[];
  logo: CompileLogo | undefined;
}

/** The cache slot of the task sheet: the Exam step's draft leaves out the pages that fill whole sheets (issue #228), so it never stands in for the printed sheet. */
const sheetVariant = (draft: boolean | undefined) => (draft ? "draft" : "angabe") as "draft" | "angabe";

/** `needBytes` loads resource and logo bytes (local engine, raw export); otherwise the server resolves them by id. `draft` builds the Exam step's task sheet without the filling extra pages. */
export async function prepareExamSources(
  input: ExamSourceInput,
  needBytes: boolean,
  draft = false
): Promise<ExamSources> {
  const { exam, exercises, libraryExercises, mcGroups, examItems, key } = input;
  // Results-only imports have no LaTeX: compiling would produce empty exercise blocks.
  if (examHasWithheldCode(exercises)) throw new Error(translate("exam.resultsOnly.noCompile"));
  const inputs = buildExerciseInputs(examItems, exercises, libraryExercises, mcGroups, exam.pageBreaks, exam.mcCorrectionHint);
  const collected = await collectExamResources(examItems, exercises, libraryExercises, mcGroups, key, needBytes);
  const accountPackages = await getAccountPackages();
  return {
    angabeTex: buildExamLatex(exam, inputs, "sans,punkte", accountPackages, { fill: !draft }),
    loesungTex: buildExamLatex(exam, inputs, "sans,punkte,antworten", accountPackages),
    resources: collected.inline,
    resourceExerciseIds: collected.exerciseIds,
    logo: await resolveCompileLogo(exam.id, needBytes),
  };
}

/** Compiles the Angabe and Lösung PDFs of an exam into the compile cache; `solution: false` compiles only the Angabe. */
export function compileExamPreview(input: ExamPreviewInput & { solution?: true }): Promise<ExamPreviewResult & { loesung: CompileResult }>;
export function compileExamPreview(input: ExamPreviewInput): Promise<ExamPreviewResult>;
export async function compileExamPreview(input: ExamPreviewInput): Promise<ExamPreviewResult> {
  const { exam } = input;
  const useLocal = effectiveLatexCompilation() === "local";
  const src = await prepareExamSources(input, useLocal, input.draft);
  // SyncTeX lets a click on the preview open the exercise in the editor (issue #347).
  const opts = { resources: src.resources, resourceExerciseIds: src.resourceExerciseIds, logo: src.logo, synctex: true };

  const angabePromise = compileWithCache(
    { kind: "exam", id: examCacheId(exam), variant: sheetVariant(input.draft) },
    src.angabeTex,
    useLocal,
    input.onStatus,
    opts
  );
  const compileLoesung = () =>
    compileWithCache({ kind: "exam", id: examCacheId(exam), variant: "loesung" }, src.loesungTex, useLocal, undefined, opts);
  // The server has two compile slots, so both sheets run at once (issue #341); the browser engine is one queue anyway.
  const loesungPromise = input.solution !== false && !useLocal ? compileLoesung() : null;
  // Never left unhandled while the task sheet is awaited: its error surfaces at the await below.
  loesungPromise?.catch(() => {});
  const angabe = await angabePromise;
  input.onAngabe?.(angabe);
  if (input.solution === false) return { angabe, loesung: null, missingGraphics: angabe.missingGraphics ?? [] };
  const loesung = await (loesungPromise ?? compileLoesung());
  return {
    angabe,
    loesung,
    missingGraphics: [...(angabe.missingGraphics ?? []), ...(loesung.missingGraphics ?? [])],
  };
}

/** The cached PDF of one variant if it was compiled from the exam's current sources, else null (the Print step needs only what it prints). */
export async function getCurrentExamVariant(
  input: ExamSourceInput,
  variant: "angabe" | "loesung"
): Promise<CachedCompileEntry | null> {
  const useLocal = effectiveLatexCompilation() === "local";
  const src = await prepareExamSources(input, useLocal);
  const opts = { resources: src.resources, resourceExerciseIds: src.resourceExerciseIds, logo: src.logo };
  return (await getCachedFor({ kind: "exam", id: examCacheId(input.exam), variant }, variant === "angabe" ? src.angabeTex : src.loesungTex, useLocal, opts)) ?? null;
}

/** The cached Angabe (and Lösung, null when it was not compiled for the current sources: the Print step compiles it only when printed) if compiled from the exam's current sources; "stale" when this exam was compiled before but its exercises, order or header changed since (issue #135); null when never compiled. */
export async function getCurrentExamPreview(
  input: ExamSourceInput & { draft?: boolean }
): Promise<{ angabe: CachedCompileEntry; loesung: CachedCompileEntry | null } | "stale" | null> {
  const id = examCacheId(input.exam);
  const variant = sheetVariant(input.draft);
  const hadAny = (await hasCompiledSlot({ kind: "exam", id, variant })) || (await hasCompiledSlot({ kind: "exam", id, variant: "loesung" }));
  if (!hadAny) return null;
  const useLocal = effectiveLatexCompilation() === "local";
  const src = await prepareExamSources(input, useLocal, input.draft);
  const opts = { resources: src.resources, resourceExerciseIds: src.resourceExerciseIds, logo: src.logo };
  const angabe = await getCachedFor({ kind: "exam", id, variant }, src.angabeTex, useLocal, opts);
  const loesung = await getCachedFor({ kind: "exam", id, variant: "loesung" }, src.loesungTex, useLocal, opts);
  return angabe ? { angabe, loesung: loesung ?? null } : "stale";
}

export type SheetStatus = "current" | "stale" | "none";

/** Whether each printed sheet of one (bound) exam is compiled from its current sources, without compiling (the Print step's versions table). */
export async function examSheetStatus(input: ExamSourceInput): Promise<{ angabe: SheetStatus; loesung: SheetStatus }> {
  const id = examCacheId(input.exam);
  const [hadAngabe, hadLoesung] = await Promise.all([hasCompiledSlot({ kind: "exam", id, variant: "angabe" }), hasCompiledSlot({ kind: "exam", id, variant: "loesung" })]);
  if (!hadAngabe && !hadLoesung) return { angabe: "none", loesung: "none" };
  const useLocal = effectiveLatexCompilation() === "local";
  const src = await prepareExamSources(input, useLocal);
  const opts = { resources: src.resources, resourceExerciseIds: src.resourceExerciseIds, logo: src.logo };
  const status = async (had: boolean, variant: "angabe" | "loesung", tex: string): Promise<SheetStatus> => {
    if (!had) return "none";
    return (await getCachedFor({ kind: "exam", id, variant }, tex, useLocal, opts)) ? "current" : "stale";
  };
  const [angabe, loesung] = await Promise.all([status(hadAngabe, "angabe", src.angabeTex), status(hadLoesung, "loesung", src.loesungTex)]);
  return { angabe, loesung };
}
