/** Builds the files of a layout report (issue #134) from the same sources the preview compiled. File names are generic on purpose: they appear in the GitHub text. */

import type { LayoutReportFileData } from "#lib/api/layoutReports";
import { examLatexSources } from "#lib/exam/examDocument";
import { prepareExamSources, type ExamPreviewInput } from "#lib/exam/examPreview";
import { prepareExerciseSources } from "#lib/latex/exercisePreview";
import { getAccountPackages } from "#lib/latex/packageSettings";
import type { LatexResourceFile } from "#lib/latex/resources";
import { stripSourceMarkers } from "#lib/latex/sourceMap";
import { publicExam, publicTexName } from "./publicText";
import { exerciseResourceRepository } from "#lib/repositories/exerciseResourceRepository";

const encoder = new TextEncoder();

function texFile(filename: string, source: string): LayoutReportFileData {
  return { filename, mimeType: "text/x-tex", content: encoder.encode(source) };
}

function mimeFor(filename: string): string {
  const ext = filename.toLowerCase().split(".").pop();
  if (ext === "pdf") return "application/pdf";
  if (ext === "png") return "image/png";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  return "application/octet-stream";
}

function resourceFiles(resources: LatexResourceFile[]): LayoutReportFileData[] {
  return resources.map((r) => ({ filename: r.filename, mimeType: mimeFor(r.filename), content: r.content }));
}

/** The previewed PDFs (blob URLs of the last compile); missing ones are skipped. */
async function pdfFiles(pdfs: { filename: string; url: string | null }[]): Promise<LayoutReportFileData[]> {
  // Blob URLs of the last compile, read in parallel; `map` keeps the order.
  const files = await Promise.all(
    pdfs.map(async ({ filename, url }): Promise<LayoutReportFileData | null> => {
      if (!url) return null;
      const content = new Uint8Array(await (await fetch(url)).arrayBuffer());
      return { filename, mimeType: "application/pdf", content };
    })
  );
  return files.filter((f): f is LayoutReportFileData => f !== null);
}

/** Both documents, their resource files and the previewed PDFs, under `<prefix>.tex` / `<prefix>-solution.*`. */
export async function sourceReportFiles(
  src: { prefix: "exam" | "exercise"; angabeTex: string; loesungTex: string; resources: LatexResourceFile[] },
  angabePdfUrl: string | null,
  loesungPdfUrl: string | null
): Promise<LayoutReportFileData[]> {
  return [
    texFile(`${src.prefix}.tex`, stripSourceMarkers(src.angabeTex)),
    texFile(`${src.prefix}-solution.tex`, stripSourceMarkers(src.loesungTex)),
    ...resourceFiles(src.resources),
    ...(await pdfFiles([
      { filename: `${src.prefix}.pdf`, url: angabePdfUrl },
      { filename: `${src.prefix}-solution.pdf`, url: loesungPdfUrl },
    ])),
  ];
}

export async function examReportFiles(
  input: Pick<ExamPreviewInput, "exam" | "exercises" | "libraryExercises" | "mcGroups" | "examItems" | "key">,
  angabePdfUrl: string | null,
  loesungPdfUrl: string | null
): Promise<LayoutReportFileData[]> {
  const src = await prepareExamSources(input, true);
  const resources = src.logo?.file ? [...src.resources, src.logo.file] : src.resources;
  // The public copies are built from placeholders, never derived from the finished LaTeX; sent only with the publication tick.
  const shared = examLatexSources({ ...input, exam: publicExam(input.exam) }, await getAccountPackages());
  return [
    ...(await sourceReportFiles({ prefix: "exam", ...src, resources }, angabePdfUrl, loesungPdfUrl)),
    texFile(publicTexName("exam.tex"), stripSourceMarkers(shared.angabeTex)),
    texFile(publicTexName("exam-solution.tex"), stripSourceMarkers(shared.loesungTex)),
  ];
}

export async function exerciseReportFiles(
  input: { name: string; latexBody: string; latexTitle?: boolean; resourceOwnerId: string; staged: boolean; key: CryptoKey | null },
  angabePdfUrl: string | null,
  loesungPdfUrl: string | null
): Promise<LayoutReportFileData[]> {
  const src = await prepareExerciseSources(input.name, input.latexBody, input.latexTitle);
  const collected = await exerciseResourceRepository.collectForCompile(
    [{ id: input.resourceOwnerId, label: src.name, staged: input.staged }],
    input.key,
    true
  );
  return sourceReportFiles({ prefix: "exercise", ...src, resources: collected.inline }, angabePdfUrl, loesungPdfUrl);
}
