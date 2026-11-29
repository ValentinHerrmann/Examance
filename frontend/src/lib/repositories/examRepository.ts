import { get } from 'svelte/store';
import { printSettingsOf } from '#lib/exam/printLayout';
import { api } from '#lib/api/client';
import { db } from '#lib/db/db';
import { resultsAreLocal, storagePolicyStore } from '#lib/stores/storagePolicy';
import { decryptExam } from '#lib/db/dbEncryption';
import { serverVersion } from '#lib/crypto/pseudonymKey';
import { enqueueOrThrow } from '#lib/services/offlineQueue';
import type { ExamRecord, ExamExerciseRecord, ExamMcGroupRecord, ExamVersion, ExtraNotes } from '#lib/db/schema';
import { invalidateOwner } from '#lib/latex/compileCache';
import { newTrashGroup, trashHeaders, type DeleteOptions } from '#lib/trash/group';
import { captureLocal, storedExamRows } from '#lib/trash/localTrash';
import { stepChecksField, type StepChecks } from '#lib/exam/examChecks';
import { splitLegacyDatum } from '#lib/utils/examLabel';

function pageBreaksField(value: unknown): string[] | null {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : null;
}

/** The versions from the API (snake_case) or a stored record (camelCase); undefined when the source has none (an old copy). */
function versionsField(value: unknown): ExamVersion[] | undefined {
  if (!Array.isArray(value) || value.length === 0) return undefined;
  return value.map((v: any, idx: number) => ({
    id: String(v.id),
    kind: v.kind === 'retake' ? 'retake' : 'group',
    label: String(v.label),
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
function extraNotesField(value: any): ExtraNotes | null | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object') return null;
  return {
    title: String(value.title ?? ''),
    description: String(value.description ?? ''),
    minHeightCm: Number(value.min_height_cm ?? value.minHeightCm),
    maxHeightCm: Number(value.max_height_cm ?? value.maxHeightCm),
    // Only off is stored: absent means on, so blocks saved before issue #228 read the same.
    ...(value.fill === false ? { fill: false } : {}),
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
function printFieldsOf(raw: any): Pick<ExamRecord, 'pageCodes' | 'printLayout' | 'stickerSpots' | 'printMode' | 'paperStyle' | 'extraPages' | 'bookletOffsetMm' | 'digitalGrading' | 'resultsQrBox' | 'cutCorner' | 'foldStrip' | 'dottedFields'> {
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
  });
  return {
    pageCodes: s.pageCodes, printLayout: s.layout, stickerSpots: s.stickerSpots, printMode: s.mode,
    paperStyle: s.paperStyle, extraPages: s.extraPages, bookletOffsetMm: s.bookletOffsetMm,
    digitalGrading: s.digitalGrading, resultsQrBox: s.resultsQrBox, cutCorner: s.cutCorner, foldStrip: s.foldStrip, dottedFields: s.dottedFields,
  };
}

function datumFields(raw: any): Pick<ExamRecord, 'datum' | 'durationMinutes'> {
  const durationMinutes = raw.duration_minutes ?? raw.durationMinutes ?? null;
  if (durationMinutes !== null || !raw.datum) return { datum: raw.datum, durationMinutes };
  return splitLegacyDatum(raw.datum);
}

export function mapApiToExamRecord(raw: any): ExamRecord {
  return {
    id: raw.id,
    teacherId: raw.teacher_id || raw.teacherId || '',
    title: raw.title,
    testart: raw.testart,
    grade: raw.grade,
    klasse: raw.klasse,
    course: raw.course ?? undefined,
    // An old record or archive still carries the minutes in the date's bracket (issue #265).
    ...datumFields(raw),
    readingMinutes: raw.reading_minutes ?? raw.readingMinutes ?? null,
    nr: raw.nr,
    fach: raw.fach,
    topic: raw.topic ?? undefined,
    lehrernachname: raw.lehrernachname,
    infoText: raw.info_text || raw.infoText,
    gradingKey: raw.grading_key || raw.gradingKey,
    versions: versionsField(raw.versions),
    // Only a copy sealed before versions carries breaks of its own; `versionsOf` reads them as version A's.
    ...(raw.versions ? {} : { pageBreaks: pageBreaksField(raw.page_breaks ?? raw.pageBreaks) }),
    nameLine: (raw.name_line ?? raw.nameLine) === true,
    mcCorrectionHint: (raw.mc_correction_hint ?? raw.mcCorrectionHint) === true,
    ...printFieldsOf(raw),
    pseudonymVersion: raw.pseudonymVersion === 2 ? 2 : serverVersion(raw),
    extraNotes: extraNotesField(raw.extra_notes !== undefined ? raw.extra_notes : raw.extraNotes),
    stepChecks: stepChecksField(raw.step_checks !== undefined ? raw.step_checks : raw.stepChecks),
    latexPreamble: raw.latex_preamble || raw.latexPreamble,
    latexTemplate: raw.latex_template || raw.latexTemplate,
    retentionUntil: raw.retention_until || raw.retentionUntil || new Date(Date.now() + 365 * 86400000).toISOString().slice(0, 10),
    compilationStatus: raw.compilation_status || raw.compilationStatus || 'pending',
    createdAt: raw.created_at || raw.createdAt || new Date().toISOString(),
    ...(raw.results_purged_at ? { resultsPurgedAt: raw.results_purged_at } : {}),
    isFavorite: (raw.is_favorite ?? raw.isFavorite) === true,
    ...((raw.archived_at ?? raw.archivedAt) ? { archivedAt: raw.archived_at ?? raw.archivedAt } : {}),
  };
}

/** A new exam keys its pseudonyms from the start (issue #177); older clients omit this and get version 1. */
const NEW_EXAM = { pseudonym_version: 2 } as const;

export function mapExamRecordToApi(exam: ExamRecord): any {
  return {
    id: exam.id,
    title: exam.title || 'Unbenannte Prüfung',
    testart: exam.testart,
    grade: exam.grade,
    klasse: exam.klasse,
    course: exam.course ?? "",
    datum: datumFields(exam).datum,
    duration_minutes: datumFields(exam).durationMinutes,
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
    // null switches the block off, undefined leaves it alone.
    extra_notes: exam.extraNotes === undefined ? undefined : extraNotesToApi(exam.extraNotes),
    latex_preamble: exam.latexPreamble,
    latex_template: exam.latexTemplate,
    retention_until: exam.retentionUntil,
  };
}

export interface ExamStructure {
  links: ExamExerciseRecord[];
  mcGroups: ExamMcGroupRecord[];
}

export const examRepository = {
    /** An exam's exercise links and MC groups from whichever store owns them. `mapApiToExamRecord` drops `exercises`/`mc_groups` and the local tables can be empty (e.g. after a lock), so this fetches from the server and only falls back to the local mirror when that fails. */
  async getStructure(examId: string): Promise<ExamStructure> {
    const local = async () => ({
      links: await db.examExercises.where('examId').equals(examId).toArray(),
      mcGroups: await db.examMcGroups.where('examId').equals(examId).toArray(),
    });
    try {
      const remote = (await api.get<any>(`/exams/${examId}`, { silentError: true })) as any;
      return {
        links: (remote.exercises ?? []).map((e: any, idx: number) => ({
          examId,
          versionId: e.version_id,
          exerciseId: e.id,
          orderIndex: e.order_index ?? idx + 1,
          mcGroupId: e.mc_group_id ?? undefined,
          subIndex: e.sub_index ?? undefined,
        })),
        mcGroups: (remote.mc_groups ?? []).map((g: any, idx: number) => ({
          id: g.id,
          examId,
          versionId: g.version_id,
          title: g.title,
          scoringText: g.scoring_text,
          orderIndex: g.order_index ?? idx + 1,
        })),
      };
    } catch {
      // Hybrid keeps a usable local mirror; all-server has nothing better.
      return local();
    }
  },

  async getAll(key: CryptoKey | null): Promise<ExamRecord[]> {
    const policy = get(storagePolicyStore);
    if (!db.exams) return [];
    try {
      // silentError: hybrid falls back to the local copy; otherwise the caller reports the thrown error.
      const rawList = await api.get<any[]>('/exams', { silentError: true });
      return rawList.map(mapApiToExamRecord);
    } catch (err: any) {
      if (policy.storageMode === 'hybrid') {
        const raw = await db.exams.toArray();
        return Promise.all(raw.map((e) => decryptExam(e, key)));
      }
      // all-server holds no local copy: an empty list would pass as "no exams" to export and erasure.
      throw err;
    }
  },

  async getById(id: string, key: CryptoKey | null): Promise<ExamRecord | undefined> {
    if (!db.exams) return undefined;
    try {
      const raw = await api.get<any>(`/exams/${id}`, { silentError: true });
      return mapApiToExamRecord(raw);
    } catch (err: any) {
      // Only "does not exist" is undefined; another failed read falls back to the local copy or throws.
      if (err?.status === 404) return undefined;
      const local = await this.getLocalById(id, key);
      if (local) return local;
      throw err;
    }
  },

  /** This browser's copy only, for callers whose server read already failed. */
  async getLocalById(id: string, key: CryptoKey | null): Promise<ExamRecord | undefined> {
    const raw = db.exams ? await db.exams.get(id) : undefined;
    return raw ? decryptExam(raw, key) : undefined;
  },

  /** Writes only the hand-set ticks, so a page holding an older copy of the exam can never overwrite them with its save(). */
  async saveStepChecks(examId: string, checks: StepChecks): Promise<void> {
    const payload = { step_checks: checks };
    try {
      await api.patch(`/exams/${examId}`, payload, { silentError: true });
    } catch (err: any) {
      enqueueOrThrow(err, `/exams/${examId}`, 'PATCH', payload);
    }
  },

  /** Writes only the overview flags (issue #252), like `saveStepChecks`; `save()` never sends them. */
  async saveFlags(examId: string, flags: { isFavorite?: boolean; archived?: boolean }): Promise<void> {
    const payload = { is_favorite: flags.isFavorite, archived: flags.archived };
    try {
      await api.patch(`/exams/${examId}`, payload, { silentError: true });
    } catch (err: any) {
      enqueueOrThrow(err, `/exams/${examId}`, 'PATCH', payload);
    }
  },

  async save(exam: ExamRecord, _key: CryptoKey | null): Promise<void> {
    if (!db.exams) return;
    const payload = mapExamRecordToApi(exam);
    if (exam.id) {
      try {
        await api.patch(`/exams/${exam.id}`, payload, { silentError: true });
      } catch (err: any) {
        if (err?.status === 404) {
          const created = { ...payload, ...NEW_EXAM };
          try {
            await api.post('/exams', created, { silentError: true });
          } catch (postErr: any) {
            enqueueOrThrow(postErr, '/exams', 'POST', created);
          }
        } else {
          enqueueOrThrow(err, `/exams/${exam.id}`, 'PATCH', payload);
        }
      }
    } else {
      const created = { ...payload, ...NEW_EXAM };
      try {
        await api.post('/exams', created, { silentError: true });
      } catch (err: any) {
        enqueueOrThrow(err, '/exams', 'POST', created);
      }
    }
  },

  /** A brand-new exam with its links in one create-only POST; save() would first probe with a 404ing PATCH. */
  async create(exam: ExamRecord, structure: { exercise_links: unknown[]; mc_groups: unknown[] }): Promise<void> {
    const payload = { ...mapExamRecordToApi(exam), ...structure, ...NEW_EXAM };
    try {
      await api.post('/exams', payload, { silentError: true });
    } catch (err: any) {
      enqueueOrThrow(err, '/exams', 'POST', payload);
    }
  },

  /** Copies an exam's header, settings and exercise links (never its results) into a new exam. Online-only like the create flow's server round trip; returns the new exam. */
  async duplicate(id: string, retentionDays = 365): Promise<ExamRecord> {
    const retentionUntil = new Date(Date.now() + retentionDays * 86400000).toISOString().slice(0, 10);
    const raw = await api.post<any>(
      `/exams/${id}/duplicate`,
      { retention_until: retentionUntil, ...NEW_EXAM },
      { silentError: true }
    );
    return mapApiToExamRecord(raw);
  },

    /** Removes every local table an exam owns. The single implementation for all exam deletions, so no owned table is missed. */
  async deleteLocalCascade(id: string, opts: DeleteOptions = {}): Promise<void> {
    if (!db.exams) return;
    // Hybrid results exist only here: keep a copy in this browser's trash (issue #125).
    if (resultsAreLocal()) {
      await captureLocal(opts, { kind: 'exam', examId: id, rows: await storedExamRows(id) });
    }

    const submissionIds = (await db.submissions.where('examId').equals(id).toArray()).map(
      (s) => s.id
    );
    const exerciseIds = (await db.exercises.where('examId').equals(id).toArray()).map((e) => e.id);

    await db.transaction(
      'rw',
      [
        db.exams,
        db.exercises,
        db.examExercises,
        db.examMcGroups,
        db.submissions,
        db.students,
        db.examStudents,
        db.exerciseScores,
        db.gradingReviews,
        db.exerciseResources,
        db.omrTemplates,
      ],
      async () => {
        await db.exerciseScores.where('submissionId').anyOf(submissionIds).delete();
        await db.gradingReviews.where('submissionId').anyOf(submissionIds).delete();
        // Resource files hang off the exercises that are about to disappear.
        await db.exerciseResources.where('exerciseId').anyOf(exerciseIds).delete();
        await db.exams.delete(id);
        await db.exercises.where('examId').equals(id).delete();
        await db.examExercises.where('examId').equals(id).delete();
        await db.examMcGroups.where('examId').equals(id).delete();
        await db.submissions.where('examId').equals(id).delete();
        await db.examStudents.where('examId').equals(id).delete();
        await db.students.where('examId').equals(id).delete();
        // One template per version, all under the exam's id index.
        await db.omrTemplates.where('examId').equals(id).delete();
      }
    );
  },

  /** The server keeps the exam in its trash (issue #125); `opts.group` ties it to this browser's copy of hybrid results. */
  async delete(id: string, opts: DeleteOptions = {}): Promise<void> {
    invalidateOwner('exam', id);
    const group = opts.group ?? newTrashGroup();
    const headers = trashHeaders({ group });
    // Server first (F10): a refused delete throws before the local cascade, so nothing is gone on one side only.
    try {
      await api.delete(`/exams/${id}`, { silentError: true, headers });
    } catch (err: any) {
      enqueueOrThrow(err, `/exams/${id}`, 'DELETE', undefined, headers);
    }
    await this.deleteLocalCascade(id, { group });
  },
};

