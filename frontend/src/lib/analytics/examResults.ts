/** Per-exam results as the stats page, the CSV and the raw export show them (one derivation, so numbers match). */
import type { ExamRecord, ExerciseRecord, ExerciseScoreRecord, StudentRecord, SubmissionRecord } from '#lib/db/schema';
import { translate } from '#lib/i18n';
import { buildSubmissionMap } from '#lib/utils/studentLookup';
import { exercisesOfVersion, findVersion, hasSeveralVersions, uniqueExercises, versionIdOf, versionsOf } from '#lib/exam/versions';
import type { CsvExportRow } from './csvExport';
import { calculateGradeFromPercentage } from './gradingKey';
import { calculateSubmissionPercentage, summarizeExam, type ExamResult, type ExamStats } from './stats';

export interface ComputedResults {
  stats: ExamStats;
  /** The default version's maximum; null when no exercise carries points. */
  totalMaxPoints: number | null;
  /** Maximum per version id (issues #339, #348): a submission's total is out of its own version's maximum. */
  maxPointsByVersion?: Map<string, number>;
}

const sumMax = (exercises: Pick<ExerciseRecord, 'maxPoints'>[]) => exercises.reduce((sum, ex) => sum + (ex.maxPoints || 0), 0);

/** The exercises a submission or student was graded on: their version's; without an exam every exercise once. */
export function exercisesOfRecord<T extends Pick<ExerciseRecord, 'id' | 'versionId'>>(exam: ExamRecord | null, exercises: T[], record: { versionId?: string | null }): T[] {
  return exam ? exercisesOfVersion(exercises, exam, versionIdOf(record, exam)) : uniqueExercises(exercises);
}

/** Maximum points per version id; one entry for an exam with a single version. */
export function maxPointsByVersion(exam: ExamRecord, exercises: Pick<ExerciseRecord, 'id' | 'versionId' | 'maxPoints'>[]): Map<string, number> {
  return new Map(versionsOf(exam).map((v) => [v.id, sumMax(exercisesOfVersion(exercises, exam, v.id))]));
}

/** Submissions without any graded exercise get no result; each is scored against its own version's exercises and maximum, with the exam's shared grading key. */
export function computeExamResults(
  exam: ExamRecord | null,
  exercises: ExerciseRecord[],
  submissions: SubmissionRecord[],
  scoreRecords: ExerciseScoreRecord[]
): ComputedResults {
  const scores = new Map<string, number>();
  for (const sc of scoreRecords) {
    if (typeof sc.score === 'number' && !Number.isNaN(sc.score)) scores.set(`${sc.submissionId}:${sc.exerciseId}`, sc.score);
  }
  const results: ExamResult[] = [];
  for (const sub of submissions) {
    const own = exercisesOfRecord(exam, exercises, sub);
    const ordered = own.map((ex) => scores.get(`${sub.id}:${ex.id}`) ?? null);
    const entry = calculateSubmissionPercentage(own.map((ex) => ex.maxPoints || 0), ordered);
    if (entry) results.push({ ...entry, submissionId: sub.id, ...(exam ? { versionId: versionIdOf(sub, exam) } : {}) });
  }
  return {
    stats: summarizeExam(results, exam?.gradingKey),
    totalMaxPoints: sumMax(exercisesOfRecord(exam, exercises, {})) || null,
    ...(exam ? { maxPointsByVersion: maxPointsByVersion(exam, exercises) } : {}),
  };
}

export type GradingState = 'complete' | 'partial' | 'ungraded';

/** Complete, provisional (some exercises ungraded) or no result at all. */
export function gradingState(result: ExamResult | undefined): GradingState {
  if (!result) return 'ungraded';
  return result.isComplete ? 'complete' : 'partial';
}

/** A CSV row plus what the summary PDF and the graded-scan export need on top. */
export interface GradeRow extends CsvExportRow {
  /** Version id of the submission, else the student's planned one; set only while the exam has several versions. */
  versionId?: string;
  submissionId?: string;
  state: GradingState;
}

/** Students from the class list exist before their exam is scanned; they are not "ungraded". */
function rowStatus(scanned: boolean, result: ExamResult | undefined): string {
  if (!scanned) return translate('stats.exportModal.notScanned');
  if (result && !result.isComplete) return translate('stats.exportModal.provisional');
  return '';
}

/** One row per student, ungraded ones included. */
export async function buildGradeRows(
  exam: ExamRecord | null,
  students: StudentRecord[],
  submissions: SubmissionRecord[],
  { stats, totalMaxPoints, maxPointsByVersion: maxByVersion }: ComputedResults
): Promise<GradeRow[]> {
  const submissionByStudent = await buildSubmissionMap(submissions, students);
  const resultBySubmission = new Map(stats.results.map((r) => [r.submissionId, r]));
  const ungraded = translate('stats.exportModal.ungraded');
  const several = exam ? hasSeveralVersions(exam) : false;

  return students.map((st) => {
    const sub = submissionByStudent.get(st.pseudonymHmac);
    const result = sub ? resultBySubmission.get(sub.id) : undefined;
    const grade = result ? calculateGradeFromPercentage(result.percentage, exam?.gradingKey) : null;
    // Unscanned students count under their planned version.
    const version = exam && several ? findVersion(exam, versionIdOf(sub ?? st, exam)) : null;
    const maxPoints = version ? (maxByVersion?.get(version.id) ?? totalMaxPoints) : totalMaxPoints;
    return {
      studentPseudonymId: st.pseudonymHmac,
      fallbackCode: st.fallbackCode || '',
      studentName: st.studentName || '',
      totalScore: result ? Math.round(result.gradedPoints * 100) / 100 : ungraded,
      maxPoints: maxPoints ?? '',
      percentage: result ? Math.round(result.percentage * 10) / 10 : ungraded,
      grade: grade?.grade ?? ungraded,
      status: rowStatus(Boolean(sub), result),
      submissionId: sub?.id,
      state: gradingState(result),
      ...(version ? { versionId: version.id, version: version.label } : {}),
    };
  });
}
