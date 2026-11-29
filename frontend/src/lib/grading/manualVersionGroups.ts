/** Paper grading per exam version (issues #339, #348): each version's students are graded on that version's exercises, in their own grid. */
import type { ExamRecord, ExamVersion, ExerciseRecord, StudentRecord, SubmissionRecord } from '#lib/db/schema';
import { exercisesOfVersion, hasSeveralVersions, uniqueExercises, versionIdOf, versionsOf } from '#lib/exam/versions';

export interface ManualVersionGroup {
  /** Null while the exam has a single version: the grid then shows no version header. */
  version: ExamVersion | null;
  exercises: ExerciseRecord[];
  students: StudentRecord[];
}

/** One group per version that has students (all of them with a single version); a student goes by their submission's version, else their planned one, else the default. */
export function manualVersionGroups(
  exam: ExamRecord | null,
  exercises: ExerciseRecord[],
  students: StudentRecord[],
  submissionByStudent: ReadonlyMap<string, SubmissionRecord>,
): ManualVersionGroup[] {
  if (!exam) return [{ version: null, exercises: uniqueExercises(exercises), students }];
  if (!hasSeveralVersions(exam)) return [{ version: null, exercises: exercisesOfVersion(exercises, exam), students }];
  const versionOfStudent = (st: StudentRecord) => versionIdOf(submissionByStudent.get(st.pseudonymHmac) ?? st, exam);
  return versionsOf(exam)
    .map((version) => ({
      version,
      exercises: exercisesOfVersion(exercises, exam, version.id),
      students: students.filter((st) => versionOfStudent(st) === version.id),
    }))
    .filter((group) => group.students.length > 0);
}
