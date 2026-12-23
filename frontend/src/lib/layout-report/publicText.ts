/** What a layout report's public GitHub text may hold (issue #134). Built only from public LaTeX and fixed wording; anything else is left out and named as such. */

import type { ExamRecord } from "#lib/db/schema";
import type { LayoutReportDetail, LayoutReportFileData } from "#lib/api/layoutReports";
import { escapeLatex } from "#lib/latex/scoreParser";
import { extractTexErrors } from "#lib/latex/texLog";

export interface ReportTexFile {
  filename: string;
  source: string;
}

/** Each exam sheet and its copy that may be published. */
const PUBLIC_NAMES = { "exam.tex": "exam-public.tex", "exam-solution.tex": "exam-solution-public.tex" } as const;

export const publicTexName = (filename: keyof typeof PUBLIC_NAMES) => PUBLIC_NAMES[filename];

/** Exact names only: a teacher's own file may end alike. */
const isPublicTexName = (filename: string) => (Object.values(PUBLIC_NAMES) as string[]).includes(filename);

/** Whether *file* is one of the generated public copies; attachments never carry the LaTeX type. */
export const isPublicCopy = (file: Pick<LayoutReportFileData, "filename" | "mimeType">) => file.mimeType === "text/x-tex" && isPublicTexName(file.filename);

/** The layout switches a public sheet copies; every printed text gets a placeholder below. A new exam field stays out until it is listed here. */
const LAYOUT_FIELDS = [
  "latexTitles", "pageBreaks", "nameLine", "mcCorrectionHint", "pageCodes", "printLayout", "printMode", "stickerSpots", "paperStyle",
  "extraPages", "digitalGrading", "resultsQrBox", "cutCorner", "foldStrip", "dottedFields", "fontSize",
] as const satisfies readonly (keyof ExamRecord)[];

/** The exam as its public LaTeX is built: same layout and exercises, placeholders for the header and the writing space texts. */
export function publicExam(exam: ExamRecord): ExamRecord {
  const layout = Object.fromEntries(LAYOUT_FIELDS.map((field) => [field, exam[field]])) as Partial<ExamRecord>;
  return {
    ...layout,
    id: "00000000-0000-0000-0000-000000000000",
    teacherId: "",
    fach: "Subject",
    testart: "Exam",
    course: "Class",
    datum: "Date",
    nr: "1",
    lehrernachname: "Name",
    infoText: "",
    versionLabel: exam.versionLabel ? "A" : null,
    extraNotes: exam.extraNotes ? { ...exam.extraNotes, title: "Notes", description: "" } : exam.extraNotes,
  };
}

/** TeX messages without any quoted text; every other message is reduced to its kind. */
const FIXED_MESSAGES = new Set([
  "Undefined control sequence.",
  "Missing $ inserted.",
  "Missing { inserted.",
  "Missing } inserted.",
  String.raw`Missing \endcsname inserted.`,
  "Missing number, treated as zero.",
  "Missing delimiter (. inserted).",
  "Illegal unit of measure (pt inserted).",
  "Extra }, or forgotten $.",
  String.raw`Extra }, or forgotten \endgroup.`,
  String.raw`Extra alignment tab has been changed to \cr.`,
  "Misplaced alignment tab character &.",
  "Too many }'s.",
  "Double superscript.",
  "Double subscript.",
  "Dimension too large.",
  "Emergency stop.",
  String.raw`LaTeX Error: Missing \begin{document}.`,
  String.raw`LaTeX Error: Something's wrong--perhaps a missing \item.`,
  "LaTeX Error: There's no line here to end.",
  "LaTeX Error: Bad math environment delimiter.",
  "LaTeX Error: Not in outer par mode.",
  "LaTeX Error: Too deeply nested.",
]);

function errorKind(line: string): string {
  const message = line.replace(/^!\s*/, "").trim();
  if (FIXED_MESSAGES.has(message)) return message;
  const kind = /^(LaTeX|Package|Class)\b[^:]*\bError:/.exec(message)?.[1] ?? "TeX";
  return `${kind} error (message left out)`;
}

/** The public file and line a TeX error points at, or null. The reported line only selects a line of the public file, so nothing else can get through. */
function publicPosition(block: string, pairs: { original: string[]; shared: string[]; filename: string }[]): string | null {
  const context = /^l\.(\d+)(?: (.*))?$/m.exec(block);
  if (!context) return null;
  const number = Number(context[1]);
  // TeX shortens a long line at its start.
  const quoted = (context[2] ?? "").replace(/^\.\.\./, "").trim();
  for (const { original, shared, filename } of pairs) {
    const line = original[number - 1];
    if (!line?.trim() || !line.includes(quoted)) continue;
    // Headers differ in length, the exercises end alike.
    const expected = number - 1 + shared.length - original.length;
    const hits = shared.flatMap((text, i) => (text === line ? [i] : []));
    if (hits.length === 0) continue;
    const hit = hits.reduce((best, i) => (Math.abs(i - expected) < Math.abs(best - expected) ? i : best), hits[0]);
    return `${filename}, line ${hit + 1}: ${shared[hit].trim()}`;
  }
  return null;
}

function publicErrors(compileError: string, texFiles: ReportTexFile[], shared: ReportTexFile[]): string {
  const pairs = shared.map((file) => {
    const original = texFiles.find((f) => f === file || PUBLIC_NAMES[f.filename as keyof typeof PUBLIC_NAMES] === file.filename) ?? file;
    return { original: original.source.split("\n"), shared: file.source.split("\n"), filename: file.filename };
  });
  const errors = extractTexErrors(compileError);
  if (errors.length === 0) return "Error message left out.";
  return errors.map((block) => `${errorKind(block.split("\n")[0])}\n${publicPosition(block, pairs) ?? "Position left out."}`).join("\n\n");
}

export interface PublicReport {
  problem: string;
  expected: string;
  compileError: string | null;
  texFiles: ReportTexFile[];
  /** True when the report has LaTeX but no copy that may be published. */
  texLeftOut: boolean;
}

export function publicReport(
  report: Pick<LayoutReportDetail, "source_kind" | "problem" | "expected" | "compile_error" | "reporter_email">,
  texFiles: ReportTexFile[]
): PublicReport {
  // An exercise sheet has no header, so its LaTeX is public as it is.
  const shared = report.source_kind === "exam" ? texFiles.filter((f) => isPublicTexName(f.filename)) : texFiles;
  const email = report.reporter_email;
  const contacts = email ? [email, escapeLatex(email)].map((form) => form.replace(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`)) : [];
  const withoutEmail = (text: string) => (contacts.length ? text.replace(new RegExp(contacts.join("|"), "gi"), "e-mail address") : text);
  return {
    problem: withoutEmail(report.problem),
    expected: withoutEmail(report.expected),
    compileError: report.compile_error ? withoutEmail(publicErrors(report.compile_error, texFiles, shared)) : null,
    texFiles: shared.map(({ filename, source }) => ({ filename, source: withoutEmail(source) })),
    texLeftOut: texFiles.length > 0 && shared.length === 0,
  };
}
