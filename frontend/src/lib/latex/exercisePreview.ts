import { compileWithCache } from "#lib/latex/compileCache";
import type { CompileResult, DrawnPagesRequest } from "#lib/latex/compiler";
import { exerciseResourceRepository } from "#lib/repositories/exerciseResourceRepository";
import { getAccountPackages } from "#lib/latex/packageSettings";
import { exerciseSources } from "#lib/latex/documentBuilder";
import type { LatexResourceFile } from "#lib/latex/resources";

export interface ExercisePreviewInput {
  /** Compile-cache slot id (exercise id, or the editor's staging id when unsaved). */
  cacheId: string;
  name: string;
  latexBody: string;
  /** The exercise's own switch: its title prints as LaTeX (#470). */
  latexTitle?: boolean;
  /** Whose resource files to attach; `staged` ones are inlined. */
  resourceOwnerId: string;
  staged: boolean;
  /** Inline files in place of the owner's (an exam proposal's part, which no exercise row holds; issue #251). */
  files?: LatexResourceFile[];
  useLocal: boolean;
  key: CryptoKey | null;
  onStatus?: (status: string) => void;
  /** Called as soon as the Angabe is ready, before the Lösung compile starts. */
  onAngabe?: (angabe: CompileResult) => void;
  /** Awaited before each compile (the export paces server compiles with it). */
  beforeCompile?: () => Promise<void>;
  /** False compiles only the Angabe (the editor's live preview while the solution pane is closed, issue #347). */
  solution?: boolean;
  /** Pages to draw before each PDF (the editor's drawn pages, issue #352). */
  drawn?: (variant: 'angabe' | 'loesung') => DrawnPagesRequest | undefined;
}

export interface ExercisePreviewResult {
  angabe: CompileResult;
  /** Null when `solution` was false. */
  loesung: CompileResult | null;
  missingGraphics: string[];
}

export interface SolutionOnlyResult {
  angabe: null;
  loesung: CompileResult;
  missingGraphics: string[];
}

/** Both standalone documents of one exercise (preview compile, layout reports). */
export async function prepareExerciseSources(
  rawName: string,
  latexBody: string,
  latexTitle = false
): Promise<{ name: string; angabeTex: string; loesungTex: string; bareLoesungTex: string }> {
  return exerciseSources(rawName, latexBody, await getAccountPackages(), latexTitle);
}

/** Compiles the Angabe and (unless `solution` is false) the Lösung PDFs of a single exercise into the compile cache; `angabe: false` compiles only the Lösung without scan aids into its own slot (the grading view's sample solution, issue #237). */
export function compileExercisePreview(input: ExercisePreviewInput & { angabe: false }): Promise<SolutionOnlyResult>;
export function compileExercisePreview(input: ExercisePreviewInput & { solution?: true }): Promise<ExercisePreviewResult & { loesung: CompileResult }>;
export function compileExercisePreview(input: ExercisePreviewInput): Promise<ExercisePreviewResult>;
export async function compileExercisePreview(input: ExercisePreviewInput & { angabe?: boolean }): Promise<ExercisePreviewResult | SolutionOnlyResult> {
  const { name, angabeTex, loesungTex, bareLoesungTex } = await prepareExerciseSources(input.name, input.latexBody, input.latexTitle);

  // Staged files are inlined: they may not exist on the server yet.
  const collected = input.files
    ? { inline: input.files, exerciseIds: [] }
    : await exerciseResourceRepository.collectForCompile(
        [{ id: input.resourceOwnerId, label: name, staged: input.staged }],
        input.key,
        input.staged || input.useLocal
      );
  // SyncTeX lets a click on the preview jump to the LaTeX (issue #347).
  const opts = { resources: collected.inline, resourceExerciseIds: collected.exerciseIds, synctex: true };

  if (input.angabe === false) {
    await input.beforeCompile?.();
    const loesung = await compileWithCache(
      { kind: "exercise", id: input.cacheId, variant: "solution" },
      bareLoesungTex, input.useLocal, input.onStatus, opts
    );
    return { angabe: null, loesung, missingGraphics: loesung.missingGraphics ?? [] };
  }
  await input.beforeCompile?.();
  const angabe = await compileWithCache(
    { kind: "exercise", id: input.cacheId, variant: "angabe" },
    angabeTex, input.useLocal, input.onStatus, { ...opts, drawn: input.drawn?.("angabe") }
  );
  input.onAngabe?.(angabe);
  if (input.solution === false) return { angabe, loesung: null, missingGraphics: angabe.missingGraphics ?? [] };
  await input.beforeCompile?.();
  const loesung = await compileWithCache(
    { kind: "exercise", id: input.cacheId, variant: "loesung" },
    loesungTex, input.useLocal, undefined, { ...opts, drawn: input.drawn?.("loesung") }
  );
  return {
    angabe,
    loesung,
    missingGraphics: [...(angabe.missingGraphics ?? []), ...(loesung.missingGraphics ?? [])],
  };
}
