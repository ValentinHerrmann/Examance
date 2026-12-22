/** The publishable form of a layout report: exam header fields, the teacher's surname and the e-mail address become neutral text (issue #134). */

import type { LayoutReportDetail } from "#lib/api/layoutReports";
import { maskComments, matchBrace } from "#lib/latex/exerciseStructure";
import { unescapeLatex } from "#lib/latex/scoreParser";

export interface ReportTexFile {
  filename: string;
  source: string;
}

/** Header macros of `buildExamLatex` and what the public text prints instead. */
const HEADER_PLACEHOLDERS: Record<string, string> = {
  Lehrernachname: "Name",
  Klasse: "Class",
  Datum: "Date",
  Info: "",
  Nr: "1",
  Gruppe: "A",
};

const headerMacro = () => new RegExp(String.raw`\\(${Object.keys(HEADER_PLACEHOLDERS).join("|")})(?![A-Za-z])\s*\{`, "g");

/** The `{...}` groups of the header macros in *text*; `end` is -1 for an unbalanced group. */
function headerGroups(text: string): { macro: string; start: number; end: number }[] {
  return [...text.matchAll(headerMacro())].map((m) => {
    const start = m.index + m[0].length - 1;
    return { macro: m[1], start, end: matchBrace(text, start) };
  });
}

/** Where an unbalanced group in an error message ends: its line, plus the indented rest of the source line TeX prints below. */
function looseEnd(text: string, start: number): number {
  return start + (/^[^\n]*(?:\n[ \t]+[^\n]*)?/.exec(text.slice(start))?.[0].length ?? 0);
}

/** *text* with neutral header fields; groups are looked up in *lookup*, which has the same offsets. */
function neutralHeader(text: string, lookup = text): string {
  let out = "";
  let pos = 0;
  for (const { macro, start, end } of headerGroups(lookup)) {
    if (start < pos) continue; // nested in a field already replaced
    out += `${text.slice(pos, start)}{${HEADER_PLACEHOLDERS[macro]}}`;
    pos = end === -1 ? looseEnd(text, start) : end;
  }
  return out + text.slice(pos);
}

/** A LaTeX file with neutral header fields, or null when a field cannot be read safely. */
export function neutralTexHeader(source: string): string | null {
  const masked = maskComments(source);
  if (headerGroups(masked).some((g) => g.end === -1)) return null;
  // The second pass covers fields in comments.
  return neutralHeader(neutralHeader(source, masked));
}

const FORMS_OF_ADDRESS = new Set(["Herr", "Frau", "Prof", "Dipl", "StR", "StRin", "OStR", "OStRin", "StD", "StDin"]);

/** The surname as typed (LaTeX and plain) and its single name parts, longest first. */
function surnameForms(texFiles: ReportTexFile[]): string[] {
  const forms = new Set<string>();
  for (const { source } of texFiles) {
    const masked = maskComments(source);
    for (const { macro, start, end } of headerGroups(masked)) {
      if (macro !== "Lehrernachname" || end === -1) continue;
      const value = source.slice(start + 1, end - 1).trim();
      const plain = unescapeLatex(value).replace(/\\[A-Za-z]+/g, " ").replace(/[{}]/g, "").trim();
      const parts = plain.match(/\p{Lu}[\p{L}\p{M}'’-]{2,}/gu) ?? [];
      for (const form of [value, plain, ...parts]) if (form.length > 1 && !FORMS_OF_ADDRESS.has(form)) forms.add(form);
    }
  }
  return [...forms].sort((a, b) => b.length - a.length);
}

const escapeRegExp = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/]/g, String.raw`\$&`);

/** Replaces whole, case-sensitive words only, also with a genitive s; `\b` would break at umlauts. */
function replaceNames(text: string, names: string[]): string {
  if (names.length === 0) return text;
  const pattern = new RegExp(String.raw`(?<![\p{L}\p{N}\\])(?:${names.map(escapeRegExp).join("|")})(?=s?(?![\p{L}\p{N}]))`, "gu");
  return text.replace(pattern, "Name");
}

export interface PublicReport {
  problem: string;
  expected: string;
  compileError: string | null;
  texFiles: ReportTexFile[];
  /** LaTeX files left out because a header field could not be read. */
  omitted: string[];
}

export function publicReport(report: Pick<LayoutReportDetail, "problem" | "expected" | "compile_error" | "reporter_email">, texFiles: ReportTexFile[]): PublicReport {
  const names = surnameForms(texFiles);
  const withoutContact = (text: string) => replaceNames(report.reporter_email ? text.replaceAll(report.reporter_email, "e-mail address") : text, names);
  const freeText = (text: string) => withoutContact(neutralHeader(text));
  const files: ReportTexFile[] = [];
  const omitted: string[] = [];
  for (const { filename, source } of texFiles) {
    const neutral = neutralTexHeader(source);
    if (neutral === null) omitted.push(filename);
    else files.push({ filename, source: withoutContact(neutral) });
  }
  return {
    problem: freeText(report.problem),
    expected: freeText(report.expected),
    compileError: report.compile_error ? freeText(report.compile_error) : null,
    texFiles: files,
    omitted,
  };
}
