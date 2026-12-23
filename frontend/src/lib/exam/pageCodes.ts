/** Page codes (issue #220, docs/dev/multi_sheet_exams.md): the QR code on every page of an exam with page codes. Plain sheets carry `EXM1:<exam tag>:<page>`, versions other than A `EXM1:<exam tag>-<label>:<page>` (issues #339, #348; a hyphen never occurs in the hex tag); personalised copies append `:<sticker ID>` (never the name), which the scan maps to the student through the exam's list. Extra sheets carry `EXM1:X` (issue #228): no exam, no page, so one printed stack serves every exam and the sticker names the student. Level Q keeps them readable through pen marks; a short ID keeps them at QR version 2, readable from 200 ppi at 14 mm. */

import { qrModuleRuns } from '#lib/qr/moduleRuns';

const PREFIX = 'EXM1';
/** The whole payload of an extra sheet's page code. */
export const EXTRA_SHEET_CODE = `${PREFIX}:X`;
/** Error correction of page codes: Q (25 %) survives a pen stroke across the code. */
export const PAGE_CODE_EC = 'Q';
/** Pages that get a code; later pages of a longer exam are matched by position, as before. */
export const MAX_PAGE_CODES = 40;

export interface PageCode {
  /** The exam's tag (`examTag`): pages of another exam are told apart. */
  tag: string;
  /** The exam version's label (`pageCodeLabel`: B–D, N…N9); absent for version A and prints from before versions. */
  version?: string;
  /** 1-based page of the printed exam. */
  page: number;
  /** The student's sticker ID on personalised copies (`parseStudentQr(...).studentNumber`), absent on plain sheets. */
  id?: string;
}

/** Eight upper-case hex characters of the exam id: upper case keeps the plain code in QR alphanumeric mode (the smallest symbol). */
export function examTag(examId: string): string {
  return examId.replace(/[^0-9a-f]/gi, '').slice(0, 8).toUpperCase();
}

/** A versioned code carries six of the tag's characters, so its label costs no QR version over a plain one (personalised codes stay at version 2). */
const VERSIONED_TAG_LENGTH = 6;

export function pageCodeText(code: PageCode): string {
  const tag = code.version ? `${code.tag.slice(0, VERSIONED_TAG_LENGTH)}-${code.version}` : code.tag;
  const base = `${PREFIX}:${tag}:${code.page}`;
  return code.id ? `${base}:${code.id}` : base;
}

/** Whether *code* belongs to the exam with tag *tag* (`examTag`), for plain and versioned codes alike. */
export function codeMatchesExam(code: PageCode, tag: string): boolean {
  return code.version ? code.tag.length === VERSIONED_TAG_LENGTH && tag.startsWith(code.tag) : code.tag === tag;
}

/** True for the page code of an extra sheet (`EXTRA_SHEET_CODE`). */
export function isExtraSheetCode(text: string): boolean {
  return text.trim() === EXTRA_SHEET_CODE;
}

/** The page code in a decoded QR text, or null for any other code (a name sticker or an extra sheet's code). */
export function parsePageCode(text: string): PageCode | null {
  const m = /^EXM1:([0-9A-F]{1,16})(?:-([A-D]|N[2-9]?))?:(\d{1,4})(?::([\s\S]+))?$/.exec(text.trim());
  if (!m) return null;
  const page = Number(m[3]);
  if (page < 1) return null;
  return { tag: m[1], ...(m[2] ? { version: m[2] } : {}), page, ...(m[4] ? { id: m[4] } : {}) };
}

/** Whether *code* names a page that can carry one: only pages up to `MAX_PAGE_CODES` get a code printed. */
export function isPrintedPage(code: PageCode): boolean {
  return code.page <= MAX_PAGE_CODES;
}

/** Dark-module runs of *text*'s QR code as `x/y/w` from the lower left, one quiet module around; `grid` counts the quiet zone. */
export function qrRuns(text: string): { grid: number; runs: string } {
  const { size, runs } = qrModuleRuns(text, PAGE_CODE_EC);
  return { grid: size + 2, runs: runs.map((r) => `${r.col + 1}/${size - r.row}/${r.length}`).join(',') };
}

/** One `\Seitencode` definition of *text* for *page*. */
function seitencode(page: number, text: string): string {
  const { grid, runs } = qrRuns(text);
  return String.raw`\Seitencode{${page}}{${grid}}{${runs}}`;
}

/** The extra sheet's two `\Seitencode` definitions (front and back carry the same code). */
export function extraSheetCodesLatex(): string {
  return [1, 2].map((page) => seitencode(page, EXTRA_SHEET_CODE)).join('\n');
}

/** The `\Seitencode` definitions of an exam version's student sheet (Schulaufgabe.sty section 11), one per page up to `MAX_PAGE_CODES`; *version* as in `PageCode.version`. */
export function pageCodesLatex(examId: string, pages = MAX_PAGE_CODES, version?: string | null): string {
  const tag = examTag(examId);
  const lines: string[] = [];
  for (let page = 1; page <= pages; page++) lines.push(seitencode(page, pageCodeText({ tag, page, ...(version ? { version } : {}) })));
  return lines.join('\n');
}
