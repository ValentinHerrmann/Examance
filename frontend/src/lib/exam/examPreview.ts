import type { ExamRecord, ExerciseRecord } from "#lib/db/schema";
import type { McGroup } from "#lib/db/dbEncryption";
import { compileWithCache, getCachedFor, hasCompiledSlot, type CachedCompileEntry } from "#lib/latex/compileCache";
import type { CompileResult } from "#lib/latex/compiler";
import type { ExamItemRef } from "#lib/exam/examContext";
import { exerciseResourceRepository } from "#lib/repositories/exerciseResourceRepository";
import { resolveCompileLogo, type CompileLogo } from "#lib/latex/logo";
import type { LatexResourceFile } from "#lib/latex/resources";
import { effectiveLatexCompilation } from "#lib/stores/capabilities";
import { getAccountPackages } from "#lib/latex/packageSettings";
import { translate } from "#lib/i18n";
import { examCacheId } from "#lib/exam/versions";
import type { PaperStyle } from "#lib/exam/printLayout";
import { examHasWithheldCode, examLatexSources, extraSheetLatex } from "#lib/exam/examDocument";

/** Resource files of every exercise in the exam, for the compiler. Files are written flat, so same-name different files conflict; mergeResources() (lib/latex/resources.ts) raises it before compiling. The server engine loads its own rows and only gets exercise ids, unless `needBytes` (local engine, raw export) asks for every file's bytes. */
export async function collectExamResources(
  examItems: ExamItemRef[],
  exercises: ExerciseRecord[],
  libraryExercises: ExerciseRecord[],
  mcGroups: McGroup[],
  sessionKey: CryptoKey | null,
  needBytes = effectiveLatexCompilation() === "local",
  inlineFiles?: ReadonlyMap<string, LatexResourceFile[]>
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
  // Owners with inline files (exam proposal parts, issue #251) are no exercise rows: never resolved by id.
  const inline = owners.filter((o) => inlineFiles?.has(o.id)).flatMap((o) => (inlineFiles!.get(o.id) ?? []).map((f) => ({ ...f, owner: o.label ?? o.id })));
  const collected = await exerciseResourceRepository.collectForCompile(owners.filter((o) => !inlineFiles?.has(o.id)), sessionKey, needBytes);
  return inline.length > 0 ? { ...collected, inline: [...collected.inline, ...inline] } : collected;
}

/** Compiles the extra sheet into the compile cache; it has no exam content, so the cache keys on the paper alone. */
export function compileExtraSheet(paper: PaperStyle, onStatus?: (status: string) => void): Promise<CompileResult> {
  const useLocal = effectiveLatexCompilation() === "local";
  return compileWithCache({ kind: "extra-sheet", id: paper, variant: "angabe" }, extraSheetLatex(paper), useLocal, onStatus, {});
}

/** What the sheet builders read: the exam's sources and the session key. */
type ExamSourceInput = Pick<ExamPreviewInput, "exam" | "exercises" | "libraryExercises" | "mcGroups" | "examItems" | "key" | "resolveLogo" | "inlineFiles">;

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
  /** Overrides the own exam's logo lookup: a shared exam's preview reads it from the shared endpoint (issue #251). */
  resolveLogo?: (needBytes: boolean) => Promise<CompileLogo | undefined>;
  /** Files by exercise id for exercises no row holds (an exam proposal's parts in a merge preview, issue #251). */
  inlineFiles?: ReadonlyMap<string, LatexResourceFile[]>;
}

export interface ExamPreviewResult {
  angabe: CompileResult;
  /** Null only when `solution: false` asked to skip it. */
  loesung: CompileResult | null;
  missingGraphics: string[];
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
  const collected = await collectExamResources(examItems, exercises, libraryExercises, mcGroups, key, needBytes, input.inlineFiles);
  const { angabeTex, loesungTex } = examLatexSources(input, await getAccountPackages(), draft);
  return {
    angabeTex,
    loesungTex,
    resources: collected.inline,
    resourceExerciseIds: collected.exerciseIds,
    logo: await (input.resolveLogo ? input.resolveLogo(needBytes) : resolveCompileLogo(exam.id, needBytes)),
  };
}

/** Compiles one sheet of prepared sources into the exam cache slot `id` (the merge preview queues each sheet on its own, issue #251). */
export function compileExamSheet(
  src: ExamSources,
  id: string,
  variant: "angabe" | "draft" | "loesung",
  useLocal: boolean,
  onStatus?: (status: string) => void
): Promise<CompileResult> {
  // SyncTeX lets a click on the preview open the exercise in the editor (issue #347).
  const opts = { resources: src.resources, resourceExerciseIds: src.resourceExerciseIds, logo: src.logo, synctex: true };
  return compileWithCache({ kind: "exam", id, variant }, variant === "loesung" ? src.loesungTex : src.angabeTex, useLocal, onStatus, opts);
}

/** Compiles the Angabe and Lösung PDFs of an exam into the compile cache; `solution: false` compiles only the Angabe. */
export function compileExamPreview(input: ExamPreviewInput & { solution?: true }): Promise<ExamPreviewResult & { loesung: CompileResult }>;
export function compileExamPreview(input: ExamPreviewInput): Promise<ExamPreviewResult>;
export async function compileExamPreview(input: ExamPreviewInput): Promise<ExamPreviewResult> {
  const { exam } = input;
  const useLocal = effectiveLatexCompilation() === "local";
  const src = await prepareExamSources(input, useLocal, input.draft);
  const angabePromise = compileExamSheet(src, examCacheId(exam), sheetVariant(input.draft), useLocal, input.onStatus);
  const compileLoesung = () => compileExamSheet(src, examCacheId(exam), "loesung", useLocal);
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
