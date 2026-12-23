/** Per-exercise grading results: IndexedDB in `hybrid`, server-side in `all-server` (`/exams/{id}/submissions/{id}/scores`). The payload (score, selected options, OMR metadata) is sealed client-side either way; the server only stores ciphertext. */

import { get } from 'svelte/store';
import { api, ApiError } from '#lib/api/client';
import { db } from '#lib/db/db';
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import { encryptScore, decryptScore } from '#lib/db/dbEncryption';
import type { ExerciseScoreRecord } from '#lib/db/schema';
import type { DeleteOptions } from '#lib/trash/group';
import { serverDelete, serverWrite } from '#lib/repositories/serverWrite';
import { captureLocal } from '#lib/trash/localTrash';
import { markStatisticsDirty } from '#lib/analytics/statisticsDirty';
import { uint8ArrayToBase64 } from '#lib/crypto/aesGcm';
import { scoreFromApi, scoreToApi } from '#lib/repositories/resultMapping';
import { emitExamChanged } from '#lib/stores/examChanges';
import { offlineQueue } from '#lib/services/offlineQueue';
import { withQueuedScores } from '#lib/services/sheetWrites';
import { workspaceIdStore } from '#lib/stores/workspaceState';
import { changedElsewhere, ivOf, knownVersion, noteOwnWrite, type SheetRead } from '#lib/grading/scoreVersions';
import type { ApiSchemas } from '#lib/api/schemas';

const submissionPath = (examId: string, submissionId: string) =>
  `/exams/${examId}/submissions/${submissionId}/scores`;

async function openAll(rows: ExerciseScoreRecord[], key: CryptoKey | null) {
  return Promise.all(rows.map((row) => decryptScore(row, key)));
}

/** A failed GET throws, never reads as "no scores": grading views delete rows they think are ungraded. */
async function fetchScores(path: string, key: CryptoKey | null, examId: string, submissionId?: string) {
  // Taken before the read: a write replayed meanwhile is then in both, never in neither.
  const waiting = get(offlineQueue).filter((req) => req.workspaceId === (get(workspaceIdStore) ?? undefined));
  const rows = await api.get<ApiSchemas['ExerciseScoreResponse'][]>(path, { silentError: true });
  return openAll((waiting.length ? withQueuedScores(rows, waiting, examId, submissionId) : rows).map((row) => scoreFromApi(row as (typeof rows)[number])), key);
}

/** The open sheet a save belongs to: written only if every row of *exerciseIds* is still the one the sheet builds on (`ERR_SCORES_CHANGED` otherwise, nothing written). */
export interface SheetGuard {
  read: SheetRead;
  exerciseIds: readonly string[];
}

/** The request rows: the sealed ones, plus the sheet's other rows as stored (or as "nothing stored"), so the server compares them too. */
function rowsToSend(submissionId: string, sealed: ExerciseScoreRecord[], sheet: SheetGuard | undefined) {
  if (!sheet) return sealed.map(scoreToApi);
  const written = new Map(sealed.map((row) => [row.exerciseId, scoreToApi(row)]));
  return [...new Set([...sheet.exerciseIds, ...written.keys()])].map((exerciseId) => {
    const known = knownVersion(sheet.read, submissionId, exerciseId);
    const asStored = { exercise_id: exerciseId, payload_ciphertext_b64: known.payloadCt ? uint8ArrayToBase64(known.payloadCt) : undefined, payload_iv_b64: ivOf(known) ?? undefined };
    return { ...(written.get(exerciseId) ?? asStored), if_payload_iv_b64: ivOf(known) };
  });
}

/** The browser's counterpart of the server's compare and upsert, for two tabs in `hybrid`. */
async function saveLocally(submissionId: string, sealed: ExerciseScoreRecord[], sheet: SheetGuard | undefined): Promise<void> {
  await db.transaction('rw', db.exerciseScores, async () => {
    const existing = new Map((await db.exerciseScores.where('submissionId').equals(submissionId).toArray()).map((row) => [row.exerciseId, row]));
    if (sheet?.exerciseIds.some((id) => changedElsewhere(sheet.read, submissionId, id, existing.get(id)))) {
      throw new ApiError(412, 'ERR_SCORES_CHANGED', 'Scores changed since they were read; nothing was written.');
    }
    await db.exerciseScores.bulkPut(sealed.map((row) => ({ ...row, id: existing.get(row.exerciseId)?.id ?? row.id })));
  });
}

export const scoreRepository = {
  async getBySubmissionId(examId: string, submissionId: string, key: CryptoKey | null) {
    if (!resultsAreLocal()) return fetchScores(submissionPath(examId, submissionId), key, examId, submissionId);
    return openAll(await db.exerciseScores.where('submissionId').equals(submissionId).toArray(), key);
  },

  /** Every score in one exam, in one read. */
  async getByExamId(examId: string, key: CryptoKey | null) {
    if (!resultsAreLocal()) return fetchScores(`/exams/${examId}/scores`, key, examId);
    const submissionIds = await db.submissions.where('examId').equals(examId).primaryKeys();
    return openAll(await db.exerciseScores.where('submissionId').anyOf(submissionIds).toArray(), key);
  },

  /** The scores of exactly these exams, in both storage modes. */
  async getAll(examIds: string[], key: CryptoKey | null) {
    return (await Promise.all(examIds.map((id) => this.getByExamId(id, key)))).flat();
  },

  /** Writes a submission's scores; rows are identified by (submissionId, exerciseId) in both stores, so re-saves never duplicate. */
  async saveMany(
    examId: string,
    submissionId: string,
    scores: ExerciseScoreRecord[],
    key: CryptoKey | null,
    /** `noQueue`: a failed server write throws instead of waiting in the offline queue; `sheet`: compare-and-set for an open grading sheet. */
    opts: { noQueue?: boolean; sheet?: SheetGuard } = {}
  ): Promise<void> {
    if (scores.length === 0 && !opts.sheet?.exerciseIds.length) return;
    markStatisticsDirty(examId);
    // One row per exercise, last one wins; a repeated exercise would duplicate in Dexie.
    const unique = [...new Map(scores.map((s) => [s.exerciseId, s])).values()];
    const sealed = await Promise.all(unique.map((s) => encryptScore({ ...s, submissionId }, key)));

    try {
      if (!resultsAreLocal()) {
        const body = { scores: rowsToSend(submissionId, sealed, opts.sheet) };
        await serverWrite('PUT', submissionPath(examId, submissionId), body, { noQueue: opts.noQueue, behindSheet: submissionId, quietCodes: ['ERR_SCORES_CHANGED'] });
      } else await saveLocally(submissionId, sealed, opts.sheet);
      for (const row of sealed) noteOwnWrite(submissionId, row.exerciseId, row);
    } finally {
      emitExamChanged(examId);
    }
  },

  saveOne(examId: string, score: ExerciseScoreRecord, key: CryptoKey | null) {
    return this.saveMany(examId, score.submissionId, [score], key);
  },

  async deleteOne(examId: string, submissionId: string, exerciseId: string, opts: DeleteOptions = {}): Promise<void> {
    markStatisticsDirty(examId);
    try {
      if (!resultsAreLocal()) {
        await serverDelete(`${submissionPath(examId, submissionId)}/${exerciseId}`, opts, submissionId);
        return noteOwnWrite(submissionId, exerciseId);
      }
      const rows = db.exerciseScores.where('submissionId').equals(submissionId).and((row) => row.exerciseId === exerciseId);
      await captureLocal(opts, { kind: 'scores', examId, submissionId, rows: { exerciseScores: await rows.toArray() } });
      await rows.delete();
      noteOwnWrite(submissionId, exerciseId);
    } finally {
      emitExamChanged(examId);
    }
  },
};
