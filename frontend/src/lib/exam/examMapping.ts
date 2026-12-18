/** The one API <-> ExamRecord mappers, pure so the agent bridge (issue #361) can use them; step checks, flags and sharing state have their own writes and are never sent by `mapExamRecordToApi`. */
import { printSettingsOf } from '#lib/exam/printLayout';
import { serverVersion } from '#lib/crypto/pseudonymCore';
import { DEFAULT_EXTRA_NOTES, type ExamRecord, type ExamVersion, type ExtraNotes } from '#lib/db/schema';
import { stepChecksField } from '#lib/exam/examChecks';
import { splitLegacyDatum } from '#lib/utils/examLabel';
import type { ExamApi, ExamSummaryApi, ExamVersionApi } from '#lib/api/schemas';

/** Wire fields read loosely: an old copy or archive may hold them malformed, and the mappers normalise them. */
type LooseWire = { versions?: unknown; extra_notes?: unknown; step_checks?: unknown; grading_key?: unknown; page_breaks?: unknown; latex_preamble?: string | null; exercises?: unknown; mc_groups?: unknown };
/** The API sends null for unset text fields that `ExamRecord` types without null; nulls pass through unchanged because stored records and their equality checks already hold them. */
type NoNull<T> = { [K in keyof T]: Exclude<T[K], null> };
type NullableKeys = keyof LooseWire | 'compilation_status';
/** An exam as `mapApiToExamRecord` reads it: the API's snake_case fields, or a stored/archived record's camelCase ones (all optional). Nulls from the API reach `ExamRecord` as-is, as before. */
export type ExamWire = Partial<Omit<ExamApi, NullableKeys>> & LooseWire & { compilation_status?: string } & Partial<Omit<ExamRecord, keyof ExamApi>>;
/** What the mappers read: the wire shape with the API's nulls typed away, as `ExamRecord` does. */
type ExamRead = NoNull<ExamWire>;
type ExamSummaryWire = ExamWire & Partial<ExamSummaryApi>;
/** A version row as the API (snake_case) or a stored record (camelCase) carries it. */
type VersionWire = Partial<ExamVersionApi> & { orderIndex?: number; pageBreaks?: unknown };
type ExtraNotesWire = { title?: string; description?: string; min_height_cm?: number; max_height_cm?: number; minHeightCm?: number; maxHeightCm?: number; fill?: boolean };

function pageBreaksField(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : null;
}

/** The versions from the API (snake_case) or a stored record (camelCase); undefined when the source has none (an old copy). */
function versionsField(value: unknown): ExamVersion[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  return (value as VersionWire[]).map((v, idx) => ({
    id: String(v.id),
    kind: v.kind === 'retake' ? 'retake' : 'group',
    label: String(v.label ?? ''),
    orderIndex: v.order_index ?? v.orderIndex ?? idx,
    datum: v.datum ?? null,
    pageBreaks: pageBreaksField(v.page_breaks !== undefined ? v.page_breaks : v.pageBreaks),
  }));
}

/** The versions as the API takes them (`PATCH /exams/{id}` replaces the list). */
export function versionsToApi(versions: ExamVersion[]): unknown[] {
  return versions.map((v) => ({
    id: v.id,
    kind: v.kind,
    label: v.label,
    order_index: v.orderIndex,
    datum: v.datum || null,
    page_breaks: v.pageBreaks && v.pageBreaks.length > 0 ? v.pageBreaks : null,
  }));
}

/** Accepts the API (snake_case) and the local (camelCase) shape; undefined stays undefined. */
function extraNotesField(value: unknown): ExtraNotes | null | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object') return null;
  const n = value as ExtraNotesWire;
  return {
    title: String(n.title ?? ''),
    description: String(n.description ?? ''),
    minHeightCm: Number(n.min_height_cm ?? n.minHeightCm ?? DEFAULT_EXTRA_NOTES.minHeightCm),
    maxHeightCm: Number(n.max_height_cm ?? n.maxHeightCm ?? DEFAULT_EXTRA_NOTES.maxHeightCm),
    // Only off is stored: absent means on, so blocks saved before issue #228 read the same.
    ...(n.fill === false ? { fill: false } : {}),
  };
}

export function extraNotesToApi(
  value: ExtraNotes | null,
): { title: string; description: string; min_height_cm: number; max_height_cm: number; fill: boolean } | null {
  return value
    ? { title: value.title, description: value.description ?? '', min_height_cm: value.minHeightCm, max_height_cm: value.maxHeightCm, fill: value.fill !== false }
    : null;
}

/** The multi-sheet print fields (issue #220), from the API's snake_case or a stored camelCase record; normalised by `printSettingsOf`. */
function printFieldsOf(raw: ExamRead): Pick<ExamRecord, 'pageCodes' | 'printLayout' | 'stickerSpots' | 'printMode' | 'paperStyle' | 'extraPages' | 'bookletOffsetMm' | 'digitalGrading' | 'resultsQrBox' | 'cutCorner' | 'foldStrip' | 'dottedFields' | 'fontSize'> {
  const s = printSettingsOf({
    pageCodes: raw.page_codes ?? raw.pageCodes,
    printLayout: raw.print_layout ?? raw.printLayout,
    stickerSpots: raw.sticker_spots ?? raw.stickerSpots,
    printMode: raw.print_mode ?? raw.printMode,
    paperStyle: raw.paper_style ?? raw.paperStyle,
    extraPages: raw.extra_pages ?? raw.extraPages,
    bookletOffsetMm: raw.booklet_offset_mm ?? raw.bookletOffsetMm,
    digitalGrading: raw.digital_grading ?? raw.digitalGrading,
    resultsQrBox: raw.results_qr_box ?? raw.resultsQrBox,
    cutCorner: raw.cut_corner ?? raw.cutCorner,
    foldStrip: raw.fold_strip ?? raw.foldStrip,
    dottedFields: raw.dotted_fields ?? raw.dottedFields,
    fontSize: raw.font_size ?? raw.fontSize,
  });
  return {
    pageCodes: s.pageCodes, printLayout: s.layout, stickerSpots: s.stickerSpots, printMode: s.mode,
    paperStyle: s.paperStyle, extraPages: s.extraPages, bookletOffsetMm: s.bookletOffsetMm,
    digitalGrading: s.digitalGrading, resultsQrBox: s.resultsQrBox, cutCorner: s.cutCorner, foldStrip: s.foldStrip, dottedFields: s.dottedFields, fontSize: s.fontSize,
  };
}

function datumFields(raw: { datum?: string | null; duration_minutes?: number | null; durationMinutes?: number | null }): Pick<ExamRecord, 'datum' | 'durationMinutes'> {
  const durationMinutes = raw.duration_minutes ?? raw.durationMinutes ?? null;
  if (durationMinutes !== null || !raw.datum) return { datum: raw.datum as string | undefined, durationMinutes };
  return splitLegacyDatum(raw.datum);
}

export function mapApiToExamRecord(wire: ExamWire): ExamRecord {
  const raw = wire as ExamRead;
  return {
    id: raw.id as string,
    teacherId: raw.teacher_id || raw.teacherId || '',
    title: raw.title as string,
    testart: raw.testart,
    grade: raw.grade,
    klasse: raw.klasse,
    course: raw.course ?? undefined,
    courseId: raw.course_id ?? raw.courseId ?? null,
    // An old record or archive still carries the minutes in the date's bracket (issue #265).
    ...datumFields(raw),
    readingMinutes: raw.reading_minutes ?? raw.readingMinutes ?? null,
    nr: raw.nr,
    fach: raw.fach,
    topic: raw.topic ?? undefined,
    lehrernachname: raw.lehrernachname,
    // `??`, not `||`: "" (cleared) must survive a round trip, undefined leaves the server's value alone.
    infoText: raw.info_text ?? raw.infoText ?? undefined,
    gradingKey: (raw.grading_key as ExamRecord['gradingKey']) || raw.gradingKey,
    versions: versionsField(raw.versions),
    // Only a copy sealed before versions carries breaks of its own; `versionsOf` reads them as version A's.
    ...(raw.versions ? {} : { pageBreaks: pageBreaksField(raw.page_breaks ?? raw.pageBreaks) }),
    nameLine: (raw.name_line ?? raw.nameLine) === true,
    mcCorrectionHint: (raw.mc_correction_hint ?? raw.mcCorrectionHint) === true,
    latexTitles: (raw.latex_titles ?? raw.latexTitles) === true,
    ...printFieldsOf(raw),
    pseudonymVersion: raw.pseudonymVersion === 2 ? 2 : serverVersion(raw),
    extraNotes: extraNotesField(raw.extra_notes !== undefined ? raw.extra_notes : raw.extraNotes),
    stepChecks: stepChecksField(raw.step_checks !== undefined ? raw.step_checks : raw.stepChecks),
    latexPreamble: raw.latex_preamble ?? raw.latexPreamble ?? undefined,
    latexTemplate: raw.latex_template ?? raw.latexTemplate ?? undefined,
    // Never invented: a made-up retention date would overwrite the server's on the next save; create sites fill `defaultRetentionUntil()`.
    retentionUntil: raw.retention_until || raw.retentionUntil || undefined,
    compilationStatus: (raw.compilation_status as ExamRecord['compilationStatus']) || raw.compilationStatus || undefined,
    createdAt: raw.created_at || raw.createdAt || undefined,
    ...((raw.results_purged_at ?? raw.resultsPurgedAt) ? { resultsPurgedAt: raw.results_purged_at ?? raw.resultsPurgedAt } : {}),
    isFavorite: (raw.is_favorite ?? raw.isFavorite) === true,
    ...((raw.archived_at ?? raw.archivedAt) ? { archivedAt: raw.archived_at ?? raw.archivedAt } : {}),
    ...sharingFields(raw),
  };
}

/** Sharing state and fork provenance (issue #251); read-only here, the server owns them. */
function sharingFields(raw: ExamRead): Pick<ExamRecord, 'isShared' | 'sharedAt' | 'shareAskedAt' | 'copiedFromExamId'> {
  const sharedAt = raw.shared_at ?? raw.sharedAt;
  const askedAt = raw.share_asked_at ?? raw.shareAskedAt;
  const parent = raw.copied_from_exam_id ?? raw.copiedFromExamId;
  return {
    isShared: (raw.is_public ?? raw.isShared) === true,
    ...(sharedAt ? { sharedAt } : {}),
    ...(askedAt ? { shareAskedAt: askedAt } : {}),
    ...(parent ? { copiedFromExamId: String(parent) } : {}),
  };
}

/** An exam of `GET /exams/summaries` (issue #414): the record without LaTeX, exercises and MC groups, plus the server's counts. In hybrid mode the student and submission counts are the server's (0), not this browser's. */
export interface ExamSummary extends ExamRecord {
  exerciseCount: number;
  studentCount: number;
  submissionCount: number;
  /** Submissions with a total score. */
  gradedCount: number;
  /** Mean total score of the graded submissions, unrounded; null with none graded, absent for an exam created offline. */
  avgScore?: number | null;
  /** Students whose live result link holds an objection that is not completely answered (the exam sidebar's rule). */
  openObjectionCount: number;
  /** Submissions with a sealed review record, which may keep an objection of an expired or revoked link (server records only). */
  reviewRecordCount?: number;
  /** Live-link objections replied before `reply_complete` existed: only their sealed items tell whether they are answered. */
  unflaggedReplyCount?: number;
}

export function mapApiToExamSummary(raw: ExamSummaryWire): ExamSummary {
  return {
    ...mapApiToExamRecord(raw),
    exerciseCount: raw.exercise_count ?? 0,
    studentCount: raw.student_count ?? 0,
    submissionCount: raw.submission_count ?? 0,
    gradedCount: raw.graded_count ?? 0,
    avgScore: raw.avg_score ?? null,
    openObjectionCount: raw.open_objection_count ?? 0,
    reviewRecordCount: raw.review_record_count ?? 0,
    unflaggedReplyCount: raw.unflagged_reply_count ?? 0,
  };
}

/** A new exam keys its pseudonyms from the start (issue #177); older clients omit this and get version 1. */
export const NEW_EXAM = { pseudonym_version: 2 } as const;

export function mapExamRecordToApi(exam: ExamRecord) {
  // Only a record without the field (a pre-#265 archive) is split; a cleared duration (null) stays cleared.
  const datum = exam.durationMinutes === undefined ? datumFields(exam) : { datum: exam.datum, durationMinutes: exam.durationMinutes };
  return {
    id: exam.id,
    title: exam.title || 'Unbenannte Prüfung',
    testart: exam.testart,
    grade: exam.grade,
    klasse: exam.klasse,
    course: exam.course ?? "",
    // Undefined leaves the stored link alone, null unlinks it (issue #374).
    ...(exam.courseId === undefined ? {} : { course_id: exam.courseId }),
    datum: datum.datum,
    duration_minutes: datum.durationMinutes,
    reading_minutes: exam.readingMinutes ?? null,
    nr: exam.nr,
    fach: exam.fach,
    // "" clears the stored topic, undefined leaves it alone (the server tells them apart).
    topic: exam.topic,
    lehrernachname: exam.lehrernachname,
    info_text: exam.infoText,
    grading_key: exam.gradingKey,
    // Undefined leaves the stored choice alone.
    name_line: exam.nameLine,
    mc_correction_hint: exam.mcCorrectionHint,
    page_codes: exam.pageCodes,
    print_layout: exam.printLayout,
    sticker_spots: exam.stickerSpots,
    print_mode: exam.printMode,
    paper_style: exam.paperStyle,
    extra_pages: exam.extraPages,
    booklet_offset_mm: exam.bookletOffsetMm,
    digital_grading: exam.digitalGrading,
    results_qr_box: exam.resultsQrBox,
    cut_corner: exam.cutCorner,
    fold_strip: exam.foldStrip,
    dotted_fields: exam.dottedFields,
    font_size: exam.fontSize,
    latex_titles: exam.latexTitles,
    // null switches the block off, undefined leaves it alone.
    extra_notes: exam.extraNotes === undefined ? undefined : extraNotesToApi(exam.extraNotes),
    latex_preamble: exam.latexPreamble,
    latex_template: exam.latexTemplate,
    retention_until: exam.retentionUntil,
  };
}
