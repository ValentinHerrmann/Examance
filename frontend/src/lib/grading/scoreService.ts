/** The one score-save path of every grading view (M2): grade page, both manual grids and the paste import. Rows go through `scoreRepository`, the total through `submissionRepository`, so both follow the storage mode. */
import { newTrashGroup } from '#lib/trash/group';
import { get } from 'svelte/store';
import type { ExerciseScoreRecord, OmrScoreMeta, StudentRecord, SubmissionRecord } from '#lib/db/schema';
import { scoreRepository } from '#lib/repositories/scoreRepository';
import { submissionRepository } from '#lib/repositories/submissionRepository';
import { loadExamEncrypted, loadExamExercisesEncrypted } from '#lib/db/dbEncryption';
import { exercisesForSubmission, uniqueExercises } from '#lib/exam/versions';
import { sessionStore } from '#lib/stores/session';
import { hasPartValues, type PartScores } from '#lib/grading/partScores';
import { heldFromAgent, isAgentSuggestion } from '#lib/grading/agentSuggestions';
import { completeTotal } from '#lib/grading/examTotals';
import { ivOf, knownVersion, samePoints, type SheetRead } from '#lib/grading/scoreVersions';

/** Live MC state of the grade page; other views carry the stored row's values forward. */
export interface McCarry {
  selectedOptions?: number[];
  omrMeta?: OmrScoreMeta;
}

type SaveOpts = {
  mc?: Readonly<Record<string, McCarry | undefined>>;
  /** The stored rows; an open sheet's (`read`) are kept current by its saves. */
  existing?: Map<string, ExerciseScoreRecord>;
  /** The open sheet's read (grade page): nothing is saved over rows changed elsewhere since (`ERR_SCORES_CHANGED`), and rows not changed here are only compared. */
  read?: SheetRead;
  clearAnnotations?: boolean;
  /** Live part scores of the grade page. Other views keep the stored parts while the total is unchanged and drop them when it was overridden. */
  parts?: Readonly<Record<string, PartScores | undefined>>;
  /** IV of the annotation layer the grade page loaded (null = none): the save then never writes over AI marks added meanwhile (`AnnotationsChangedError`, issue #361). */
  ifAnnotationIv?: Uint8Array | null;
  /** The grade page's new annotation layer; like the total it reaches `submission` only once the save succeeded, so a retry still sees the stored layer. */
  annotation?: Pick<SubmissionRecord, 'annotationCt' | 'annotationIv' | 'annotationAgentAt' | 'hasAnnotations'>;
  /** The teacher looked through the sheet an agent marked (`AgentLayerNotice`). */
  annotationsChecked?: boolean;
};

/** What a save does with one exercise: write `row`, delete the stored row, or keep it; `effective` is the score it ends up with. */
type RowPlan = { row?: ExerciseScoreRecord; clear?: boolean; effective: number | null };

/** Stored parts belong to the stored total: a total changed elsewhere (score grid, paste import) drops them. */
function storedParts(row: ExerciseScoreRecord | undefined, score: number | undefined): PartScores | undefined {
  return row?.score === score ? row?.partScores : undefined;
}

function planRow(
  submissionId: string,
  exerciseId: string,
  row: ExerciseScoreRecord | undefined,
  value: number | null | undefined,
  opts: SaveOpts,
): RowPlan {
  const score = typeof value === 'number' && !Number.isNaN(value) ? value : undefined;
  const parts = opts.parts ? opts.parts[exerciseId] : storedParts(row, score);
  const keptParts = hasPartValues(parts) ? parts : undefined;
  // A partly graded exercise is stored with its parts but without a score.
  if (score !== undefined || (opts.parts && keptParts)) {
    const mc = opts.mc?.[exerciseId];
    return {
      row: {
        id: crypto.randomUUID(),
        submissionId,
        exerciseId,
        score,
        selectedOptions: mc?.selectedOptions ?? row?.selectedOptions,
        // Without the grading page's state (score grid, paste import) every changed value was typed.
        omrMeta: mc?.omrMeta ?? (row?.omrMeta && !opts.mc && score !== row.score ? heldFromAgent(row.omrMeta) : row?.omrMeta),
        partScores: keptParts,
      },
      effective: score ?? null,
    };
  }
  // A scanned MC reading only looks ungraded; an AI suggestion the teacher cleared is gone (Clear brought it back on reload).
  if ((row?.omrMeta && !isAgentSuggestion(row.omrMeta)) || row?.decryptFailed || keptParts) return { effective: row?.score ?? null };
  return { clear: true, effective: null };
}

/** Whether the planned row is written; an open sheet's unchanged row is only compared. */
const isWritten = (planned: ExerciseScoreRecord, stored: ExerciseScoreRecord | undefined, read: SheetRead | undefined): boolean =>
  !(read && stored && samePoints(planned, stored));

/** Whether there is a stored row to delete; one an open sheet never saw is not its to delete. */
const isStored = (submissionId: string, exerciseId: string, stored: ExerciseScoreRecord | undefined, read: SheetRead | undefined): boolean =>
  read ? ivOf(knownVersion(read, submissionId, exerciseId)) !== null : stored !== undefined;

/** The rows one save writes and deletes, and the score every exercise ends up with. */
function planSave(submissionId: string, exerciseIds: readonly string[], existing: ReadonlyMap<string, ExerciseScoreRecord>, values: ReadonlyMap<string, number | null>, opts: SaveOpts) {
  const toSave: ExerciseScoreRecord[] = [];
  const toClear: string[] = [];
  const effective = new Map<string, number | null>();
  for (const exerciseId of exerciseIds) {
    const row = existing.get(exerciseId);
    const plan: RowPlan = values.has(exerciseId)
      ? planRow(submissionId, exerciseId, row, values.get(exerciseId), opts)
      : { effective: row?.score ?? null };
    if (plan.row && isWritten(plan.row, row, opts.read)) toSave.push(plan.row);
    if (plan.clear && isStored(submissionId, exerciseId, row, opts.read)) toClear.push(exerciseId);
    effective.set(exerciseId, plan.effective);
  }
  return { toSave, toClear, effective };
}

/** Saves `values` (exercise id -> score; `null` clears, a missing id stays as it is) and the submission's total, which is set only when every exercise of `exerciseIds` has a score. Never deletes a row carrying OMR data (an AI suggestion is not), part scores of a partly graded exercise, or one that failed to decrypt: they only look ungraded (frontend `CLAUDE.md`). Returns the effective score per exercise. */
export async function saveSubmissionScores(
  examId: string,
  submission: SubmissionRecord,
  exerciseIds: readonly string[],
  values: ReadonlyMap<string, number | null>,
  opts: SaveOpts = {},
): Promise<Map<string, number | null>> {
  const key = get(sessionStore).sessionKey;
  const existing =
    opts.existing ??
    new Map((await scoreRepository.getBySubmissionId(examId, submission.id, key)).map((r) => [r.exerciseId, r]));

  const { toSave, toClear, effective } = planSave(submission.id, exerciseIds, existing, values, opts);
  await scoreRepository.saveMany(examId, submission.id, toSave, key, opts.read ? { sheet: { read: opts.read, exerciseIds } } : {});
  if (opts.read) for (const row of toSave) opts.existing?.set(row.exerciseId, row);
  // Cleared scores and annotations of one save are one trash entry (issue #125).
  const group = newTrashGroup();
  await Promise.all(toClear.map((exerciseId) => scoreRepository.deleteOne(examId, submission.id, exerciseId, { group })));
  if (opts.read) for (const exerciseId of toClear) opts.existing?.delete(exerciseId);

  const saved: SubmissionRecord = { ...submission, ...opts.annotation, totalScore: completeTotal([...effective.values()]) };
  // Grading never changes the scan: re-sending it would upload the whole PDF on every autosave, or write a stale copy over pages scanned since.
  await submissionRepository.save(saved, key, {
    clearAnnotations: opts.clearAnnotations,
    annotationsChecked: opts.annotationsChecked,
    ifAnnotationIv: opts.ifAnnotationIv,
    clearTotal: saved.totalScore === undefined,
    group,
    omitScan: true,
  });
  Object.assign(submission, saved);
  return effective;
}

/** Writes the total of the points as they are stored (server mode), e.g. after waiting saves joined points entered elsewhere; unreadable points leave it alone. */
export async function refreshTotal(examId: string, submissionId: string): Promise<void> {
  const key = get(sessionStore).sessionKey;
  const [exam, exercises, submission, rows] = await Promise.all([
    loadExamEncrypted(examId, key),
    loadExamExercisesEncrypted(examId, key),
    submissionRepository.getById(examId, submissionId, key, { scan: false }),
    scoreRepository.getBySubmissionId(examId, submissionId, key),
  ]);
  if (!exam || !submission || rows.some((row) => row.decryptFailed)) return;
  const scores = new Map(rows.map((row) => [row.exerciseId, row.score ?? null]));
  const own = uniqueExercises(exercisesForSubmission(exercises, exam, submission));
  await submissionRepository.setServerTotal(examId, submissionId, completeTotal(own.map((ex) => scores.get(ex.id) ?? null)));
}

/** The empty submission paper grading attaches to, for a student who has none yet (e.g. one entered on the Students page). */
export async function submissionForStudent(examId: string, student: Pick<StudentRecord, 'pseudonymHmac' | 'pseudonymVersion' | 'versionId'>): Promise<SubmissionRecord> {
  const submission: SubmissionRecord = {
    id: crypto.randomUUID(),
    examId,
    pseudonymHmac: student.pseudonymHmac,
    pseudonymVersion: student.pseudonymVersion,
    createdAt: new Date().toISOString(),
    // A paper-graded student wrote their planned version (issues #339, #348).
    ...(student.versionId ? { versionId: student.versionId } : {}),
  };
  await submissionRepository.save(submission, get(sessionStore).sessionKey);
  return submission;
}
