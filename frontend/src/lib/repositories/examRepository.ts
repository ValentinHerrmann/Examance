import type { CourseExamFields } from '#lib/courses/courseExamFields';
import { errorStatus } from '#lib/utils/errorText';
import { get } from 'svelte/store';
import { api } from '#lib/api/client';
import type { ExamApi, ExamSummaryApi } from '#lib/api/schemas';
import { db } from '#lib/db/db';
import { deleteSubmissionRows } from '#lib/db/submissionRows';
import { resultsAreLocal, storagePolicyStore } from '#lib/stores/storagePolicy';
import { decryptExam } from '#lib/db/dbEncryption';
import { mapApiToExamRecord, mapApiToExamSummary, mapExamRecordToApi, NEW_EXAM, type ExamSummary } from '#lib/exam/examMapping';
import { enqueueOrThrow } from '#lib/services/offlineQueue';
import type { ExamRecord, ExamExerciseRecord, ExamMcGroupRecord, ExerciseRecord } from '#lib/db/schema';
import { mapExamExercises } from '#lib/repositories/exerciseRepository';
import { invalidateOwner } from '#lib/latex/compileCache';
import { newTrashGroup, trashHeaders, type DeleteOptions } from '#lib/trash/group';
import { captureLocal, storedExamRows } from '#lib/trash/localTrash';
import type { StepChecks } from '#lib/exam/examChecks';
import { emitExamChanged } from '#lib/stores/examChanges';
import { defaultRetentionUntil, retentionError } from '#lib/exam/retention';
import { retentionWindow } from '#lib/stores/capabilities';

export interface ExamStructure {
  links: ExamExerciseRecord[];
  mcGroups: ExamMcGroupRecord[];
}

/** The HTTP status of a thrown API error (undefined for anything else, e.g. a network failure). */

/** One create-only POST of an exam, queued on a transient failure. */
async function postExam(created: Record<string, unknown>): Promise<void> {
  try {
    await api.post('/exams', created, { silentError: true });
  } catch (err) {
    enqueueOrThrow(err, '/exams', 'POST', created);
  }
}

/** The create that replaces an exam the server no longer has: it needs a date inside today's window, so an expired one becomes the default (#466). */
function recreated(exam: ExamRecord, payload: Record<string, unknown>): Record<string, unknown> {
  const expired = !!exam.retentionUntil && retentionError(exam.retentionUntil, retentionWindow()) !== null;
  return { ...payload, ...(expired ? { retention_until: defaultRetentionUntil(Date.now(), retentionWindow()) } : {}), ...NEW_EXAM };
}

/** An exam's exercise links and MC groups as local rows, from a server exam (`GET /exams/{id}` or a `GET /exams` item). MC membership must be carried: a link rebuilt without `mcGroupId`/`subIndex` would overwrite the stored one and empty its group. */
export function mapExamStructure(remote: Pick<ExamApi, 'id' | 'exercises' | 'mc_groups'>): ExamStructure {
  const examId = remote.id;
  return {
    links: (remote.exercises ?? []).map((e, idx) => ({
      examId,
      versionId: e.version_id as string,
      exerciseId: e.id,
      orderIndex: e.order_index ?? idx + 1,
      mcGroupId: e.mc_group_id ?? undefined,
      subIndex: e.sub_index ?? undefined,
    })),
    mcGroups: (remote.mc_groups ?? []).map((g, idx) => ({
      id: g.id,
      examId,
      versionId: g.version_id,
      title: g.title,
      scoringText: g.scoring_text,
      orderIndex: g.order_index ?? idx + 1,
    })),
  };
}

export const examRepository = {
  /** An exam's exercise links and MC groups from the server; a failed read throws, since archive and export must never pack a stale or empty local mirror. */
  async getStructure(examId: string): Promise<ExamStructure> {
    const remote = await api.get<ExamApi>(`/exams/${examId}`, { silentError: true });
    return mapExamStructure({ ...remote, id: examId });
  },

  async getAll(key: CryptoKey | null): Promise<ExamRecord[]> {
    const policy = get(storagePolicyStore);
    if (!db.exams) return [];
    try {
      // silentError: hybrid falls back to the local copy; otherwise the caller reports the thrown error.
      const rawList = await api.get<ExamApi[]>('/exams', { silentError: true });
      return rawList.map(mapApiToExamRecord);
    } catch (err) {
      if (policy.storageMode === 'hybrid') {
        const raw = await db.exams.toArray();
        return Promise.all(raw.map((e) => decryptExam(e, key)));
      }
      // all-server holds no local copy: an empty list would pass as "no exams" to export and erasure.
      throw err;
    }
  },

  /** Every exam for overviews, without LaTeX, exercises and MC groups but with its counts (issue #414); a failed read throws, the caller falls back or reports it. */
  async getSummaries(): Promise<ExamSummary[]> {
    const rawList = await api.get<ExamSummaryApi[]>('/exams/summaries', { silentError: true });
    return rawList.map(mapApiToExamSummary);
  },

  async getById(id: string, key: CryptoKey | null): Promise<ExamRecord | undefined> {
    if (!db.exams) return undefined;
    try {
      const raw = await api.get<ExamApi>(`/exams/${id}`, { silentError: true });
      return mapApiToExamRecord(raw);
    } catch (err) {
      // Only "does not exist" is undefined; another failed read falls back to the local copy or throws.
      if (errorStatus(err) === 404) return undefined;
      const local = await this.getLocalById(id, key);
      if (local) return local;
      throw err;
    }
  },

  /** The exam and its exercises from one `GET /exams/{id}`, which embeds them (issue #414); exam undefined when it does not exist; `raw` is the response as sent, for the exam mirror. A failed read throws: the caller falls back to `getById` + `exerciseRepository.getByExamId`. */
  async getWithExercises(id: string): Promise<{ exam: ExamRecord | undefined; exercises: ExerciseRecord[]; raw?: ExamApi }> {
    try {
      const raw = await api.get<ExamApi>(`/exams/${id}`, { silentError: true });
      return { exam: mapApiToExamRecord(raw), exercises: mapExamExercises(raw.exercises ?? []), raw };
    } catch (err) {
      if (errorStatus(err) === 404) return { exam: undefined, exercises: [] };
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
    } catch (err) {
      enqueueOrThrow(err, `/exams/${examId}`, 'PATCH', payload);
    }
    emitExamChanged(examId);
  },

  /** Links the exam to a course and writes the values it fills (issue #374), like `saveStepChecks`: an exam held by a page without its links must never go through save(). */
  async saveCourseLink(examId: string, courseId: string, fields: CourseExamFields): Promise<void> {
    const payload = { course_id: courseId, course: fields.course, klasse: fields.klasse, ...(fields.fach ? { fach: fields.fach } : {}), ...(fields.grade ? { grade: fields.grade } : {}) };
    try {
      await api.patch(`/exams/${examId}`, payload, { silentError: true });
    } catch (err) {
      enqueueOrThrow(err, `/exams/${examId}`, 'PATCH', payload);
    }
    emitExamChanged(examId);
  },

  /** Writes only the overview flags (issue #252), like `saveStepChecks`; `save()` never sends them. */
  async saveFlags(examId: string, flags: { isFavorite?: boolean; archived?: boolean }): Promise<void> {
    const payload = { is_favorite: flags.isFavorite, archived: flags.archived };
    try {
      await api.patch(`/exams/${examId}`, payload, { silentError: true });
    } catch (err) {
      enqueueOrThrow(err, `/exams/${examId}`, 'PATCH', payload);
    }
    emitExamChanged(examId);
  },

  /** Writes the exam; an update leaves out a retention date outside the server's window, which only the stored, expired date can be here (the editors refuse a typed one and show why, #466), so the server keeps it instead of answering 422. */
  async save(exam: ExamRecord, _key: CryptoKey | null): Promise<void> {
    if (!db.exams) return;
    const payload = mapExamRecordToApi(exam);
    if (exam.id) {
      const outside = !!exam.retentionUntil && retentionError(exam.retentionUntil, retentionWindow()) !== null;
      const patch = outside ? { ...payload, retention_until: undefined } : payload;
      try {
        await api.patch(`/exams/${exam.id}`, patch, { silentError: true });
      } catch (err) {
        if (errorStatus(err) !== 404) enqueueOrThrow(err, `/exams/${exam.id}`, 'PATCH', patch);
        else await postExam(recreated(exam, payload));
      }
    } else {
      await postExam({ ...payload, ...NEW_EXAM });
    }
    emitExamChanged(exam.id);
  },

  /** A brand-new exam with its links in one create-only POST; save() would first probe with a 404ing PATCH. */
  async create(exam: ExamRecord, structure: { exercise_links: unknown[]; mc_groups: unknown[] }): Promise<void> {
    const payload = { ...mapExamRecordToApi(exam), ...structure, ...NEW_EXAM };
    try {
      await api.post('/exams', payload, { silentError: true });
    } catch (err) {
      enqueueOrThrow(err, '/exams', 'POST', payload);
    }
    emitExamChanged(exam.id);
  },

  /** Copies an exam's header, settings and exercise links (never its results) into a new exam. Online-only like the create flow's server round trip; returns the new exam. */
  async duplicate(id: string): Promise<ExamRecord> {
    const raw = await api.post<ExamApi>(
      `/exams/${id}/duplicate`,
      { retention_until: defaultRetentionUntil(Date.now(), retentionWindow()), ...NEW_EXAM },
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

    const submissionIds = (await db.submissions.where('examId').equals(id).primaryKeys()) as string[];
    const exerciseIds = (await db.exercises.where('examId').equals(id).toArray()).map((e) => e.id);

    await db.transaction(
      'rw',
      [
        db.exams,
        db.exercises,
        db.examExercises,
        db.examMcGroups,
        db.submissions,
        db.submissionBlobs,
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
        await deleteSubmissionRows((await db.submissions.where('examId').equals(id).primaryKeys()) as string[]);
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
    } catch (err) {
      enqueueOrThrow(err, `/exams/${id}`, 'DELETE', undefined, headers);
    }
    await this.deleteLocalCascade(id, { group });
    emitExamChanged(id);
  },
};

