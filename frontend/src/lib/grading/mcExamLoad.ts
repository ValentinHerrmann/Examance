/** The MC-relevant exercises of an exam from this browser's vault; kept apart from `mcExerciseHash.ts` so that module stays free of Dexie for the agent bridge (issue #361). */
import type { ExerciseRecord } from '#lib/db/schema';
import { loadExamExercisesEncrypted, loadExercisesEncrypted, loadLocalMcGroups } from '#lib/db/dbEncryption';
import { resolveMcExercises } from './mcExerciseHash';

/** The MC-relevant exercises resolved from the exam's own ones (`exercises`, already loaded) and its local MC groups. */
export async function resolveExamExerciseSets(
  examId: string,
  exercises: ExerciseRecord[],
  key: CryptoKey | null
): Promise<{ all: ExerciseRecord[]; mc: ExerciseRecord[] }> {
  const mcGroups = await loadLocalMcGroups(examId);
  // The library only fills group members the exam's own exercises lack (`resolveMcExercises` prefers those), so it is read only then (issue #414).
  const own = new Set(exercises.map((ex) => ex.id));
  const needsLibrary = mcGroups.some((group) => group.memberIds.some((id) => !own.has(id)));
  const libraryExercises = needsLibrary ? await loadExercisesEncrypted(key).catch(() => []) : [];
  return { all: exercises, mc: resolveMcExercises(exercises, libraryExercises, mcGroups) };
}

/** The exam's own exercises and the MC-relevant ones resolved from them (library rows, local MC groups), from one load. */
export async function loadExamExerciseSets(
  examId: string,
  key: CryptoKey | null
): Promise<{ all: ExerciseRecord[]; mc: ExerciseRecord[] }> {
  return resolveExamExerciseSets(examId, await loadExamExercisesEncrypted(examId, key), key);
}

/** Loads exam exercises, library exercises, and local MC groups from IndexedDB, then returns the resolved MC-relevant exercises for the exam. */
export async function loadExamMcExercises(examId: string, key: CryptoKey | null): Promise<ExerciseRecord[]> {
  return (await loadExamExerciseSets(examId, key)).mc;
}
