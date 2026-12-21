/** Per-exercise grading results: IndexedDB in `hybrid`, server-side in `all-server` (`/exams/{id}/submissions/{id}/scores`). The payload (score, selected options, OMR metadata) is sealed client-side either way; the server only stores ciphertext. */

import { api } from '#lib/api/client';
import { db } from '#lib/db/db';
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import { encryptScore, decryptScore } from '#lib/db/dbEncryption';
import type { ExerciseScoreRecord } from '#lib/db/schema';
import type { DeleteOptions } from '#lib/trash/group';
import { serverDelete, serverWrite } from '#lib/repositories/serverWrite';
import { captureLocal } from '#lib/trash/localTrash';
import { markStatisticsDirty } from '#lib/analytics/statisticsDirty';
import { scoreFromApi, scoreToApi } from '#lib/repositories/resultMapping';
import { emitExamChanged } from '#lib/stores/examChanges';
import type { ApiSchemas } from '#lib/api/schemas';

const submissionPath = (examId: string, submissionId: string) =>
  `/exams/${examId}/submissions/${submissionId}/scores`;

async function openAll(rows: ExerciseScoreRecord[], key: CryptoKey | null) {
  return Promise.all(rows.map((row) => decryptScore(row, key)));
}

/** A failed GET throws, never reads as "no scores": grading views delete rows they think are ungraded. */
async function fetchScores(path: string, key: CryptoKey | null) {
  return openAll((await api.get<ApiSchemas['ExerciseScoreResponse'][]>(path, { silentError: true })).map(scoreFromApi), key);
}

export const scoreRepository = {
  async getBySubmissionId(examId: string, submissionId: string, key: CryptoKey | null) {
    if (!resultsAreLocal()) return fetchScores(submissionPath(examId, submissionId), key);
    return openAll(await db.exerciseScores.where('submissionId').equals(submissionId).toArray(), key);
  },

  /** Every score in one exam, in one read. */
  async getByExamId(examId: string, key: CryptoKey | null) {
    if (!resultsAreLocal()) return fetchScores(`/exams/${examId}/scores`, key);
    const submissionIds = await db.submissions.where('examId').equals(examId).primaryKeys();
    return openAll(await db.exerciseScores.where('submissionId').anyOf(submissionIds).toArray(), key);
  },

  async getAll(examIds: string[], key: CryptoKey | null) {
    if (resultsAreLocal()) return openAll(await db.exerciseScores.toArray(), key);
    return (await Promise.all(examIds.map((id) => this.getByExamId(id, key)))).flat();
  },

    /** Writes a submission's scores; rows are identified by (submissionId, exerciseId) in both stores, so re-saves never duplicate. */
  async saveMany(
    examId: string,
    submissionId: string,
    scores: ExerciseScoreRecord[],
    key: CryptoKey | null,
    /** `noQueue`: a failed server write throws instead of waiting in the offline queue. */
    opts: { noQueue?: boolean } = {}
  ): Promise<void> {
    if (scores.length === 0) return;
    markStatisticsDirty(examId);
    // One row per exercise, last one wins; a repeated exercise would duplicate in Dexie.
    const unique = [...new Map(scores.map((s) => [s.exerciseId, s])).values()];
    const sealed = await Promise.all(unique.map((s) => encryptScore({ ...s, submissionId }, key)));

    try {
      if (!resultsAreLocal()) {
        return await serverWrite('PUT', submissionPath(examId, submissionId), { scores: sealed.map(scoreToApi) }, { noQueue: opts.noQueue });
      }
      const existing = await db.exerciseScores.where('submissionId').equals(submissionId).toArray();
      const idOf = new Map(existing.map((row) => [row.exerciseId, row.id]));
      await db.exerciseScores.bulkPut(sealed.map((row) => ({ ...row, id: idOf.get(row.exerciseId) ?? row.id })));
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
      if (!resultsAreLocal()) return await serverDelete(`${submissionPath(examId, submissionId)}/${exerciseId}`, opts);
      const rows = db.exerciseScores.where('submissionId').equals(submissionId).and((row) => row.exerciseId === exerciseId);
      await captureLocal(opts, { kind: 'scores', examId, submissionId, rows: { exerciseScores: await rows.toArray() } });
      await rows.delete();
    } finally {
      emitExamChanged(examId);
    }
  },
};
