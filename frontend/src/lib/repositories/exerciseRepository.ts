import { api } from '#lib/api/client';
import { db } from '#lib/db/db';
import { decryptExercise } from '#lib/db/dbEncryption';
import { enqueueOrThrow } from '#lib/services/offlineQueue';
import { trashHeaders, type DeleteOptions } from '#lib/trash/group';
import type { ExerciseRecord } from '#lib/db/schema';
import { mapApiToExerciseRecord, mapExerciseRecordToApi } from '#lib/exercise-library/exerciseMapping';
import { invalidateOwner } from '#lib/latex/compileCache';
import { emitAllExamsChanged } from '#lib/stores/examChanges';
import { errorStatus } from '#lib/utils/errorText';
import type { ApiSchemas, ExerciseApi } from '#lib/api/schemas';

/** An exam's exercises as the API sends them (`/exams/{id}/exercises` or embedded in `GET /exams/{id}`), in exam order. */
export function mapExamExercises(rawList: ExerciseApi[]): ExerciseRecord[] {
  const mapped = rawList.map(mapApiToExerciseRecord);
  mapped.sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0) || (a.subIndex || 0) - (b.subIndex || 0));
  return mapped;
}

export const exerciseRepository = {
  async getAll(_key: CryptoKey | null): Promise<ExerciseRecord[]> {
    // silentError: a failed read throws and the caller reports it; never an empty library.
    const rawList = await api.get<ExerciseApi[]>('/exercises', { silentError: true });
    return rawList.map(mapApiToExerciseRecord);
  },

  async getByExamId(examId: string, key: CryptoKey | null): Promise<ExerciseRecord[]> {
    try {
      return mapExamExercises(await api.get<ExerciseApi[]>(`/exams/${examId}/exercises`, { silentError: true }));
    } catch (err) {
      // Server unreachable: fall back to the local copy; without one, never answer "no exercises".
      const links = await db.examExercises.where('examId').equals(examId).toArray();
      links.sort((a, b) => (a.orderIndex || 0) - (b.orderIndex || 0) || (a.subIndex || 0) - (b.subIndex || 0));
      if (links.length > 0) {
        // Local reads and decryption only, so they run in parallel; `map` keeps the link order.
        const exercises = await Promise.all(
          links.map(async (link): Promise<ExerciseRecord | null> => {
            const rawEx = await db.exercises.get(link.exerciseId);
            if (!rawEx) return null;
            const ex = await decryptExercise(rawEx, key);
            return { ...ex, orderIndex: link.orderIndex, subIndex: link.subIndex, mcGroupId: link.mcGroupId, versionId: link.versionId };
          })
        );
        return exercises.filter((ex): ex is ExerciseRecord => ex !== null);
      }
      const raw = await db.exercises.where('examId').equals(examId).toArray();
      if (raw.length > 0) {
        return Promise.all(raw.map((ex) => decryptExercise(ex, key)));
      }
      throw err;
    }
  },

  async save(ex: ExerciseRecord, _key: CryptoKey | null): Promise<void> {
    const payload = mapExerciseRecordToApi(ex);
    try {
      await api.post('/exercises', payload, { silentError: true });
    } catch (err: unknown) {
      // POST /exercises is create-only and answers 409 for an id it already knows. Re-queuing that POST could never succeed — it just replayed the same conflict on every flush. An existing exercise is a PATCH.
      if (errorStatus(err) === 409) {
        const { id: _id, ...patchPayload } = payload;
        return exerciseRepository.update(ex.id, patchPayload);
      }
      enqueueOrThrow(err, '/exercises', 'POST', payload);
    }
    // An exercise may be linked into any exam, and its text feeds the print check's stamp.
    emitAllExamsChanged();
  },

  /** The one write of an existing exercise: PATCHes the fields in `patch` as sent (nulls included), queued when offline. */
  async update(id: string, patch: Record<string, unknown>): Promise<void> {
    try {
      await api.patch(`/exercises/${id}`, patch, { silentError: true });
    } catch (err) {
      enqueueOrThrow(err, `/exercises/${id}`, 'PATCH', patch);
    }
    emitAllExamsChanged();
  },

  /** Copies an own group (current version of each variant) into a new private group. Online-only: a queued duplicate could replay into another workspace. */
  async duplicate(id: string): Promise<{ groupId: string; exercises: ExerciseRecord[] }> {
    const res = await api.post<ApiSchemas['CopyResponse']>(`/exercises/${id}/duplicate`, undefined, {
      silentError: true,
    });
    return { groupId: res.group_id, exercises: res.exercises.map(mapApiToExerciseRecord) };
  },

  /** The server keeps the deleted version, its files, exam links and scores in its trash (issue #125). */
  async delete(id: string, opts: DeleteOptions = {}): Promise<void> {
    invalidateOwner('exercise', id);
    const headers = trashHeaders(opts);
    try {
      await api.delete(`/exercises/${id}`, { silentError: true, headers });
    } catch (err: unknown) {
      // A refused delete throws here, so the exercise stays on both sides.
      enqueueOrThrow(err, `/exercises/${id}`, 'DELETE', undefined, headers);
    }
    // The server cascades its own rows; drop the local mirror after a done or queued delete, or an IndexedDB fallback would bring the exercise back.
    await db.exercises.delete(id);
    await db.exerciseResources.where('exerciseId').equals(id).delete();
    emitAllExamsChanged();
  },
};
