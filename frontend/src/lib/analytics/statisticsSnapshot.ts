/** Anonymised statistics of one exam (issue #238, docs/dev/statistics_snapshots.md): an unlinked, shuffled score matrix that outlives the results. The one builder and reader of the payload. */
import type { ExamRecord, ExamVersion, ExerciseRecord, ExerciseScoreRecord, SubmissionRecord } from '#lib/db/schema';
import { exercisesOfVersion, findVersion, hasSeveralVersions, versionIdOf, versionsOf } from '#lib/exam/versions';

/** v2 (issues #339, #348) adds the exam versions; v1 records stay readable. */
export const STATISTICS_SNAPSHOT_VERSION = 2;
/** Every payload version `snapshotRecords` reads. */
export const READABLE_SNAPSHOT_VERSIONS: readonly number[] = [1, 2];

/** Exam fields kept so the record still reads after the exam is gone; never a name of a person (no `lehrernachname`). */
const EXAM_FIELDS = ['title', 'testart', 'grade', 'klasse', 'course', 'datum', 'durationMinutes', 'readingMinutes', 'nr', 'fach', 'topic', 'gradingKey'] as const;
const EXERCISE_FIELDS = ['name', 'title', 'maxPoints', 'questionType', 'penalty', 'variantKey', 'exerciseGroupId', 'topicTag', 'subject', 'grade'] as const;

export type SnapshotExam = Pick<ExamRecord, 'id' | (typeof EXAM_FIELDS)[number]>;
export type SnapshotExercise = Pick<ExerciseRecord, 'id' | (typeof EXERCISE_FIELDS)[number]> & {
  /** v2, several versions only: the versions linking the exercise (each exercise is listed once). */
  versionIds?: string[];
};

/** An exam version as kept (v2, several versions only); a label is no personal data, the record stays sealed anyway. */
export type SnapshotVersion = Pick<ExamVersion, 'id' | 'label' | 'kind'>;

/** One graded paper: no submission id, pseudonym, scan, ink, OMR data or time. */
export interface SnapshotRow {
  total: number | null;
  scores: Record<string, number>;
  mc?: Record<string, number[]>;
  /** v2, several versions only: the label of the version the paper was written in. */
  version?: string;
}

export interface StatisticsSnapshot {
  v: 1 | 2;
  computedAt: string;
  exam: SnapshotExam;
  /** v2, several versions only, in print order. */
  versions?: SnapshotVersion[];
  exercises: SnapshotExercise[];
  rows: SnapshotRow[];
}

function pick<T extends object, K extends keyof T>(source: T, keys: readonly K[]): Pick<T, K> {
  const out = {} as Pick<T, K>;
  for (const k of keys) if (source[k] !== undefined && source[k] !== null) out[k] = source[k];
  return out;
}

/** Fisher-Yates with crypto randomness, so row order says nothing about scan or class-list order. */
function shuffle<T>(items: T[]): T[] {
  const out = [...items];
  const rand = new Uint32Array(1);
  for (let i = out.length - 1; i > 0; i--) {
    crypto.getRandomValues(rand);
    const j = rand[0] % (i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && !Number.isNaN(v);

/** The exam's scores per submission, limited to the exercises of its own version (rows kept from another version never count). */
function scoresBySubmission(scores: ExerciseScoreRecord[], knownOf: (submissionId: string) => Set<string> | undefined): Map<string, ExerciseScoreRecord[]> {
  const out = new Map<string, ExerciseScoreRecord[]>();
  for (const sc of scores) {
    if (!knownOf(sc.submissionId)?.has(sc.exerciseId)) continue;
    const list = out.get(sc.submissionId);
    if (list) list.push(sc);
    else out.set(sc.submissionId, [sc]);
  }
  return out;
}

/** One paper's row without anything that links it to the student; null when nothing on it is graded. */
function rowOf(sub: SubmissionRecord, scores: ExerciseScoreRecord[], version: string | undefined): SnapshotRow | null {
  const total = isNumber(sub.totalScore) ? sub.totalScore : null;
  const points: Record<string, number> = {};
  const mc: Record<string, number[]> = {};
  for (const sc of scores) {
    if (isNumber(sc.score)) points[sc.exerciseId] = sc.score;
    if (sc.selectedOptions?.length) mc[sc.exerciseId] = [...sc.selectedOptions];
  }
  if (total === null && Object.keys(points).length === 0) return null;
  return { total, scores: points, ...(Object.keys(mc).length > 0 ? { mc } : {}), ...(version ? { version } : {}) };
}

/** Each exercise once; with several versions, it lists the versions that link it. */
function snapshotExercises(exam: ExamRecord, exercises: ExerciseRecord[], several: boolean): SnapshotExercise[] {
  const byId = new Map<string, SnapshotExercise>();
  for (const ex of exercises) {
    const kept = byId.get(ex.id) ?? { id: ex.id, ...pick(ex, EXERCISE_FIELDS) };
    if (several) kept.versionIds = [...new Set([...(kept.versionIds ?? []), versionIdOf(ex, exam)])];
    byId.set(ex.id, kept);
  }
  return [...byId.values()];
}

/** The exam's record, or null when nothing is graded (an empty record must never replace a kept one). */
export function buildStatisticsSnapshot(
  exam: ExamRecord,
  exercises: ExerciseRecord[],
  submissions: SubmissionRecord[],
  scores: ExerciseScoreRecord[],
  now: Date = new Date(),
): StatisticsSnapshot | null {
  // A single-version exam keeps the v1 shape apart from `v`.
  const several = hasSeveralVersions(exam);
  const known = new Map(versionsOf(exam).map((v) => [v.id, new Set(exercisesOfVersion(exercises, exam, v.id).map((ex) => ex.id))]));
  const versionOfSubmission = new Map(submissions.map((sub) => [sub.id, versionIdOf(sub, exam)]));
  const bySubmission = scoresBySubmission(scores, (id) => known.get(versionOfSubmission.get(id) ?? ''));
  const rows = submissions
    .filter((sub) => sub.examId === exam.id)
    .map((sub) => rowOf(sub, bySubmission.get(sub.id) ?? [], several ? findVersion(exam, versionIdOf(sub, exam)).label : undefined))
    .filter((row): row is SnapshotRow => row !== null);
  if (rows.length === 0) return null;
  return {
    v: STATISTICS_SNAPSHOT_VERSION,
    computedAt: now.toISOString(),
    exam: { id: exam.id, ...pick(exam, EXAM_FIELDS) },
    ...(several ? { versions: versionsOf(exam).map((v) => ({ id: v.id, label: v.label, kind: v.kind })) } : {}),
    exercises: snapshotExercises(exam, exercises, several),
    rows: shuffle(rows),
  };
}

export interface SnapshotRecords {
  exam: ExamRecord;
  exercises: ExerciseRecord[];
  submissions: SubmissionRecord[];
  scores: ExerciseScoreRecord[];
}

/** The record as stand-in rows (ids `stats:<exam>:<n>`), so every existing statistics function reads it unchanged; reads v1 and v2 (a v2 exercise comes back once per version that links it, as live links do). */
export function snapshotRecords(snapshot: StatisticsSnapshot): SnapshotRecords {
  const examId = snapshot.exam.id;
  const versions: ExamVersion[] | undefined = snapshot.versions?.map((v, i) => ({ id: v.id, kind: v.kind, label: v.label, orderIndex: i, pageBreaks: null }));
  const versionByLabel = new Map((versions ?? []).map((v) => [v.label, v.id]));
  const submissions: SubmissionRecord[] = [];
  const scores: ExerciseScoreRecord[] = [];
  snapshot.rows.forEach((row, i) => {
    const id = `stats:${examId}:${i}`;
    const versionId = row.version ? versionByLabel.get(row.version) : undefined;
    submissions.push({ id, examId, pseudonymHmac: id, createdAt: snapshot.computedAt, ...(row.total === null ? {} : { totalScore: row.total }), ...(versionId ? { versionId } : {}) });
    for (const [exerciseId, score] of Object.entries(row.scores)) {
      scores.push({ id: `${id}:${exerciseId}`, submissionId: id, exerciseId, score, ...(row.mc?.[exerciseId] ? { selectedOptions: row.mc[exerciseId] } : {}) });
    }
  });
  return {
    exam: { retentionUntil: '', compilationStatus: 'compiled', createdAt: snapshot.computedAt, ...snapshot.exam, teacherId: '', ...(versions ? { versions } : {}) },
    exercises: snapshot.exercises.flatMap(({ versionIds, ...ex }) => {
      const record = { ...ex, maxPoints: ex.maxPoints ?? 0, penalty: ex.penalty ?? 0, examId };
      return versionIds?.length ? versionIds.map((versionId) => ({ ...record, versionId })) : [record];
    }),
    submissions,
    scores,
  };
}

/** The record moved onto an imported exam: its exam, exercise and version ids follow the import's id map. */
export function remapSnapshot(snapshot: StatisticsSnapshot, examId: string, remapId: (id: string) => string): StatisticsSnapshot {
  const remapKeys = <T>(map: Record<string, T>) => Object.fromEntries(Object.entries(map).map(([id, v]) => [remapId(id), v]));
  return {
    ...snapshot,
    exam: { ...snapshot.exam, id: examId },
    ...(snapshot.versions ? { versions: snapshot.versions.map((v) => ({ ...v, id: remapId(v.id) })) } : {}),
    exercises: snapshot.exercises.map((ex) => ({ ...ex, id: remapId(ex.id), ...(ex.versionIds ? { versionIds: ex.versionIds.map(remapId) } : {}) })),
    rows: snapshot.rows.map((row) => ({ ...row, scores: remapKeys(row.scores), ...(row.mc ? { mc: remapKeys(row.mc) } : {}) })),
  };
}
