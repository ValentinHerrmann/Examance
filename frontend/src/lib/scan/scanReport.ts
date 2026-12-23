/** The scan report (docs/dev/multi_sheet_exams.md "Scan report"): where every page of an upload went and why, downloaded as CSV from the scan page. Kept in the tab only, never sent anywhere. */
import { csvBytes } from "#lib/analytics/csvExport";
import { logExportAction } from "#lib/gdpr/exportAudit";
import { examFileName, FILE_KIND, type ExamFileFields } from "#lib/export/fileName";
import { downloadBlob } from "#lib/utils/download";
import { translate } from "#lib/i18n";
import type { PageCodes, PdfPageRef } from "#lib/scan/pageGrouping";

/** What the page's codes said. */
export interface CodesRead {
  page?: number;
  version?: string;
  sticker: boolean;
  extra: boolean;
  foreign: boolean;
  unknownId?: string;
}

/** How the page's student was found: a sticker, the sticker ID of its page code (roster), an ID learned from a sticker of this upload, the page before it (no code of its own), or not at all; `unread`: the page could not be rendered or decoded (its own unmatched scan). */
export type StudentSource = "sticker" | "pageCode" | "learned" | "continued" | "unknownId" | "foreign" | "unread";

/** Where the page landed: its printed slot, the slot after its sheet's front (inferred), after the exam's pages (extra sheet, repeated page, other version, no code). */
export type Placement = "slot" | "inferred" | "extra" | "repeated" | "otherVersion" | "loose";

export interface ScanReportRow {
  file: string;
  /** 1-based page of the uploaded file. */
  filePage: number;
  /** The half of an A3 booklet sheet. */
  half?: "left" | "right";
  codes: CodesRead;
  student: StudentSource;
  /** The student (or fallback code) of the scan the page went to. */
  scan?: string;
  /** 1-based page in that stored scan. */
  position?: number;
  placement?: Placement;
}

export function describeCodes(codes: PageCodes): CodesRead {
  const page = codes.page ?? codes.unprintedPage;
  return {
    ...(page === undefined ? {} : { page }),
    ...(codes.version ? { version: codes.version } : {}),
    sticker: Boolean(codes.sticker),
    extra: Boolean(codes.extra),
    foreign: codes.foreign,
    ...(codes.unknownId ? { unknownId: codes.unknownId } : {}),
  };
}

/** Where a saved page landed; *placed*: it took its printed slot. */
export function placementOf(ref: PdfPageRef, placed: boolean): Placement {
  if (ref.extra) return "extra";
  if (placed) return ref.inferred ? "inferred" : "slot";
  if (ref.otherVersion) return "otherVersion";
  return ref.page === undefined ? "loose" : "repeated";
}

function codesText(codes: CodesRead): string {
  const parts: string[] = [];
  if (codes.page !== undefined) parts.push(translate("scanning.report.codePage", { page: codes.page, version: codes.version ?? "A" }));
  if (codes.unknownId) parts.push(translate("scanning.report.codeId", { id: codes.unknownId }));
  if (codes.sticker) parts.push(translate("scanning.report.codeSticker"));
  if (codes.extra) parts.push(translate("scanning.report.codeExtra"));
  if (codes.foreign) parts.push(translate("scanning.report.codeForeign"));
  return parts.length ? parts.join(", ") : translate("scanning.report.codeNone");
}

const halfText = (half: "left" | "right") => translate(half === "left" ? "scanning.report.half.left" : "scanning.report.half.right");

/** The report as CSV bytes, headers and values in the app's language. */
export function scanReportCsv(rows: readonly ScanReportRow[]): Uint8Array {
  const header = (["file", "filePage", "codes", "student", "scan", "position", "placement"] as const).map((k) => translate(`scanning.report.col.${k}`));
  return csvBytes(
    header,
    rows.map((row) => [
      row.file,
      row.half ? `${row.filePage} (${halfText(row.half)})` : row.filePage,
      codesText(row.codes),
      translate(`scanning.report.student.${row.student}`),
      row.scan ?? "",
      row.position || "",
      row.placement ? translate(`scanning.report.placement.${row.placement}`) : "",
    ]),
  );
}

/** Audit-logs the export (the report names students), then downloads it. */
export async function downloadScanReport(examId: string, exam: ExamFileFields, rows: readonly ScanReportRow[], key: CryptoKey | null): Promise<void> {
  await logExportAction(examId, "CSV", key, "Scan report");
  downloadBlob(new Blob([scanReportCsv(rows) as BlobPart], { type: "text/csv;charset=utf-8;" }), examFileName(exam, [FILE_KIND.scanReport], "csv"));
}
