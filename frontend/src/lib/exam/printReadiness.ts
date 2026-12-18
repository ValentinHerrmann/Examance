import { contentHref, studentsHref } from "#lib/utils/links";
import type { ExamPreviewStatus } from "#lib/components/exam/ExamPreviewPanel.svelte";
import type { StickerEntry } from "#lib/qr/stickerSheet";
import type { ExamRecord } from "#lib/db/schema";
import type { TranslationKey, TranslationVars } from "#lib/i18n";
import { versionsOf } from "#lib/exam/versions";
import { unplannedStudents } from "#lib/exam/versionPrint";

type Translate = (key: TranslationKey, vars?: TranslationVars) => string;
export type ReadinessLevel = "ok" | "warn" | "info";
export interface ReadinessRow {
  level: ReadinessLevel;
  text: string;
  href?: string;
}

export interface ReadinessInput {
  examId: string;
  exerciseCount: number;
  /** The exam's students; null while loading. */
  entries: StickerEntry[] | null;
  entriesError: string;
  studentCount: number;
  /** Several versions are compiled and printed per version. */
  multi: boolean;
  versionPlan: Pick<ExamRecord, "id" | "versions"> | undefined;
  versionsReadyCount: number;
  preview: ExamPreviewStatus | undefined;
  hasMc: boolean;
  mode: "stickers" | "copies";
  copiesUnavailable: string | null;
}

type Row = ReadinessRow;

function previewPdfRow(preview: ExamPreviewStatus, $t: Translate): Row {
  if (preview.pdf === "current") return { level: "ok", text: preview.timing ? `${$t("exam.print.ready.pdfCurrent")} (${preview.timing})` : $t("exam.print.ready.pdfCurrent") };
  return preview.pdf === "stale" ? { level: "warn", text: $t("exam.print.ready.pdfStale") } : { level: "info", text: $t("exam.print.ready.pdfNone") };
}

function omrRow(omrState: ExamPreviewStatus["omr"], $t: Translate): Row {
  const omr = { ready: "omrReady", stale: "omrStale", none: "omrNone", checking: "omrChecking" } as const;
  const omrLevel = { ready: "ok", stale: "warn", none: "info", checking: "info" } as const;
  return { level: omrLevel[omrState], text: $t(`exam.print.ready.${omr[omrState]}`) };
}

function contentRows(i: ReadinessInput, $t: Translate): Row[] {
  const rows: Row[] = [i.exerciseCount > 0 ? { level: "ok", text: $t("exam.print.ready.exercises", { count: i.exerciseCount }) } : { level: "warn", text: $t("exam.print.ready.noExercises"), href: contentHref(i.examId) }];
  if (i.entriesError) rows.push({ level: "warn", text: $t("exam.print.ready.studentsFailed") });
  else if (i.entries) rows.push(i.studentCount > 0 ? { level: "ok", text: $t("exam.print.ready.students", { count: i.studentCount }) } : { level: "warn", text: $t("exam.print.ready.noStudents"), href: studentsHref(i.examId) });
  return rows;
}

/** The Print step's readiness list: what is in place and what still blocks the print jobs. */
export function printReadiness(i: ReadinessInput, $t: Translate): ReadinessRow[] {
  const rows = contentRows(i, $t);
  if (i.multi && i.versionPlan) {
    const total = versionsOf(i.versionPlan).length;
    rows.push({ level: i.versionsReadyCount === total ? "ok" : "warn", text: $t("versions.print.table.ready", { ready: i.versionsReadyCount, count: total }) });
  }
  if (i.preview && !i.multi) rows.push(previewPdfRow(i.preview, $t));
  if (i.preview && i.hasMc) rows.push(omrRow(i.preview.omr, $t));
  if (i.mode === "copies" && i.copiesUnavailable) rows.push({ level: "warn", text: i.copiesUnavailable });
  const unplanned = i.mode === "copies" && i.entries && i.versionPlan ? unplannedStudents(i.entries, i.versionPlan) : [];
  if (unplanned.length) rows.push({ level: "warn", text: $t("versions.print.unplanned", { names: unplanned.join(", ") }), href: studentsHref(i.examId) });
  return rows;
}
