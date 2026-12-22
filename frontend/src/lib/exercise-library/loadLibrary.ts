import { api } from '#lib/api/client';
import type { ExerciseApi } from '#lib/api/schemas';
import { db } from '#lib/db/db';
import { encryptExercise } from '#lib/db/dbEncryption';
import type { ExerciseRecord } from '#lib/db/schema';
import { mapApiToExerciseRecord } from '#lib/exercise-library/exerciseMapping';

/** The library's own exercises from the server, mirrored sealed into IndexedDB for the exam pages' offline fallback; throws when the server cannot answer. Exercises whose code was withheld (results-only imports) belong to their exam, not the library. */
export async function loadLibraryExercises(key: CryptoKey | null): Promise<ExerciseRecord[]> {
  const remote = await api.get<ExerciseApi[]>('/exercises', { silentError: true });
  const exercises = remote.map(mapApiToExerciseRecord).filter((ex) => !ex.codeWithheld);
  await db.exercises.bulkPut(await Promise.all(exercises.map((ex) => encryptExercise(ex, key))));
  return exercises;
}
