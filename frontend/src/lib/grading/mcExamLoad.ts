/** The MC-relevant exercises of an exam from this browser's vault; kept apart from `mcExerciseHash.ts` so that module stays free of Dexie for the agent bridge (issue #361). */
import type { ExerciseRecord } from '#lib/db/schema';
import { loadExamExercisesEncrypted, loadExercisesEncrypted, loadLocalMcGroups } from '#lib/db/dbEncryption';
import { resolveMcExercises } from './mcExerciseHash';

/** Loads exam exercises, library exercises, and local MC groups from IndexedDB, then returns the resolved MC-relevant exercises for the exam. */
export async function loadExamMcExercises(
  examId: string,
  key: CryptoKey | null
): Promise<ExerciseRecord[]> {
  const [exercises, libraryExercises, mcGroups] = await Promise.all([
    loadExamExercisesEncrypted(examId, key),
    (async () => {
      try {
        return await loadExercisesEncrypted(key);
      } catch {
        return [];
      }
    })(),
    loadLocalMcGroups(examId),
  ]);
  return resolveMcExercises(exercises, libraryExercises, mcGroups);
}
