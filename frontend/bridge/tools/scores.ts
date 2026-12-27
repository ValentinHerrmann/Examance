/** `scores:write`: point suggestions only (docs/dev/agent_bridge.md): an unconfirmed `source: 'agent'` row the teacher confirms one by one in the app; never over a row the teacher, the scan reader or a confirmation produced, never on an MC question. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { exercisesOfRecord } from '#lib/analytics/examResults';
import { agentPartKeys, isAgentSuggestion, isHeldFromAgent, partsHeldFromAgent } from '#lib/grading/agentSuggestions';
import { isMcQuestion } from '#lib/grading/mcScore';
import { recalculateAutoScores } from '#lib/grading/autoScore';
import type { VectorStroke } from '#lib/grading/gradingStore';
import { exerciseParts, partTotal, REST_KEY, restMax, type PartInfo } from '#lib/grading/partScores';
import { sealRecord, SCORE_CODEC } from '#lib/crypto/recordCodec';
import { scoreToApi } from '#lib/repositories/resultMapping';
import { uint8ArrayToBase64 } from '#lib/crypto/aesGcm';
import type { ExerciseRecord, ExerciseScoreRecord, OmrScoreMeta } from '#lib/db/schema';
import { ApiError } from '../api';
import { loadExam, loadScores, loadSubmission } from '../results';
import { readStrokes } from '../scanAccess';
import { answer, idPart, studentScopeBlocked } from './common';
import { LOCAL_ONLY, requireStudentScope, type StudentContext } from './student';
import { errorText } from '#lib/utils/errorText';

const suggestion = z.object({
  exercise_id: z.string(),
  points: z.number().min(0).optional().describe('Points for an exercise without parts.'),
  part_scores: z.record(z.string(), z.number().min(0)).optional().describe('Points per part letter, e.g. {"a": 2, "b": 1.5}; required for an exercise with parts, every part included. "_" holds points outside the parts, when the exercise has any.'),
  confidence: z.enum(['sure', 'unsure']).describe('"unsure" when the teacher should look closely.'),
  note: z.string().min(1).max(500).describe('Short reason the teacher reads beside the suggestion.'),
});

type Suggestion = z.infer<typeof suggestion>;

/** Why this row may not be (over)written, or null: only an empty row or an unconfirmed agent row is free. */
export function blockedBy(row: ExerciseScoreRecord | undefined): string | null {
  if (!row) return null;
  if (row.decryptFailed) return 'unreadable: the stored row could not be opened';
  if (isAgentSuggestion(row.omrMeta)) return isHeldFromAgent(row.omrMeta) ? 'already_confirmed: the teacher set or confirmed the points here' : null;
  if (row.omrMeta || hasValues(row)) return 'already_confirmed: the exercise has points from the teacher or the scan';
  return null;
}

/** Why AI tools may not write one part (*key*, or `REST_KEY` for marks without a part) of an exercise: the row's lock, or the teacher set or confirmed that part alone (issue #237). */
export function blockedPart(row: ExerciseScoreRecord | undefined, key: string): string | null {
  const reason = blockedBy(row);
  if (reason || !isAgentSuggestion(row?.omrMeta) || !isHeldFromAgent(row?.omrMeta, key)) return reason;
  return `already_confirmed: the teacher set or confirmed ${key === REST_KEY ? 'the points outside the parts' : `part ${key}`} of this AI suggestion`;
}

/** Why AI tools may not write anything of an exercise: the row's lock, or each of its parts is confirmed on its own (the row may still wait for the teacher). */
export function blockedExercise(ex: ExerciseRecord, row: ExerciseScoreRecord | undefined): string | null {
  const keys = agentPartKeys(ex);
  const reason = blockedBy(row);
  if (reason || keys.length === 0 || keys.some((key) => blockedPart(row, key) === null)) return reason;
  return 'already_confirmed: the teacher set or confirmed every part of this exercise';
}

/** A cleared value is stored as null (sealed JSON), so only a number, a ticked option or a part value counts. */
function hasValues(row: ExerciseScoreRecord): boolean {
  return row.score != null || (row.selectedOptions?.length ?? 0) > 0 || Object.values(row.partScores ?? {}).some((v) => v != null);
}

function wholeScore(ex: ExerciseRecord, s: Suggestion): Pick<ExerciseScoreRecord, 'score'> {
  if (s.part_scores) throw new Error('this exercise has no parts; give points');
  if (s.points === undefined) throw new Error('points missing');
  if (s.points > ex.maxPoints) throw new Error(`at most ${ex.maxPoints} points`);
  return { score: s.points };
}

function scoreFromParts(ex: ExerciseRecord, parts: PartInfo[], s: Suggestion): Pick<ExerciseScoreRecord, 'score' | 'partScores'> {
  if (s.points !== undefined || !s.part_scores) throw new Error(`this exercise has parts (${parts.map((p) => p.label).join(', ')}); give part_scores for each`);
  const rest = restMax(ex);
  const allowed = new Map([...parts.map((p) => [p.label, p.max] as const), ...(rest > 0 ? [[REST_KEY, rest] as const] : [])]);
  for (const [label, value] of Object.entries(s.part_scores)) {
    const max = allowed.get(label);
    if (max === undefined) throw new Error(`no part "${label}"`);
    if (value > max) throw new Error(`part ${label}: at most ${max} points`);
  }
  const missing = parts.filter((p) => s.part_scores?.[p.label] === undefined).map((p) => p.label);
  if (missing.length) throw new Error(`part_scores missing for ${missing.join(', ')}`);
  return { score: partTotal(ex, s.part_scores) ?? undefined, partScores: { ...s.part_scores } };
}

/** The score payload of one suggestion, checked against the exercise's maxima; throws the reason when it does not fit. */
export function suggestedScore(ex: ExerciseRecord, s: Suggestion): Pick<ExerciseScoreRecord, 'score' | 'partScores'> {
  if (isMcQuestion(ex)) throw new Error('MC questions are graded from the scan, not by AI suggestions');
  const parts = exerciseParts(ex);
  return parts.length === 0 ? wholeScore(ex, s) : scoreFromParts(ex, parts, s);
}

/** A new suggestion over a partly confirmed agent row (issue #237): the parts the teacher confirmed, also before an earlier agent write, keep their points and confirmation; only the open ones change. */
export function keepConfirmedParts(
  ex: ExerciseRecord,
  existing: ExerciseScoreRecord | undefined,
  next: Pick<ExerciseScoreRecord, 'score' | 'partScores'>
): Pick<ExerciseScoreRecord, 'score' | 'partScores'> & Pick<OmrScoreMeta, 'partsReviewedAt' | 'earlierReview'> {
  const meta = isAgentSuggestion(existing?.omrMeta) ? existing?.omrMeta : undefined;
  const held = partsHeldFromAgent(meta);
  if (held.length === 0) return next;
  // Points for the whole exercise only: they cannot be told from the kept parts, so the parts stay as they are.
  const partScores = { ...(next.partScores ?? existing?.partScores) };
  for (const key of held) partScores[key] = existing?.partScores?.[key] ?? null;
  return { score: partTotal(ex, partScores) ?? undefined, partScores, partsReviewedAt: meta?.partsReviewedAt, earlierReview: meta?.earlierReview };
}

/** The rows to write and the suggestions skipped with their reason. */
export function planSuggestions(submissionId: string, own: Map<string, ExerciseRecord>, rows: ExerciseScoreRecord[], suggestions: Suggestion[]) {
  const byExercise = new Map(rows.map((r) => [r.exerciseId, r]));
  const skipped: { exercise_id: string; reason: string }[] = [];
  const records: ExerciseScoreRecord[] = [];
  for (const s of suggestions) {
    const ex = own.get(s.exercise_id);
    const existing = byExercise.get(s.exercise_id);
    try {
      if (!ex) throw new Error('not an exercise of this submission\'s version');
      const reason = blockedExercise(ex, existing);
      if (reason) throw new Error(reason);
      const { partsReviewedAt, earlierReview, ...score } = keepConfirmedParts(ex, existing, suggestedScore(ex, s));
      records.push({
        id: existing?.id ?? randomUUID(),
        submissionId,
        exerciseId: ex.id,
        ...score,
        omrMeta: { source: 'agent', confidence: s.confidence === 'sure' ? 'high' : 'ambiguous', agentNote: s.note, partsReviewedAt, earlierReview },
      });
    } catch (err: unknown) {
      skipped.push({ exercise_id: s.exercise_id, reason: errorText(err) });
    }
  }
  return { records, skipped };
}

/** Why a row was not written: the teacher (or the app) saved it after this tool read it (issue #459). */
export const CHANGED_MEANWHILE = 'changed_meanwhile: the teacher changed this score while you worked; nothing was written here. Read results_get again before suggesting';

/** Exercise ids a 412 `ERR_SCORES_CHANGED` names; null for any other error. */
function changedExercises(err: unknown): string[] | null {
  if (!(err instanceof ApiError) || err.status !== 412 || err.code !== 'ERR_SCORES_CHANGED') return null;
  const ids = (err.detail as { exercise_ids?: unknown } | undefined)?.exercise_ids;
  return Array.isArray(ids) ? ids.map(String) : [];
}

/** Seals and stores agent score rows through `PUT …/scores`, each only if its stored row is still the one in *read*; returns the exercise ids skipped because it changed meanwhile (never retried over). */
export async function writeAgentRows(ctx: StudentContext, examId: string, submissionId: string, records: ExerciseScoreRecord[], read: ExerciseScoreRecord[]): Promise<string[]> {
  const readIv = new Map(read.map((r) => [r.exerciseId, r.payloadIv ? uint8ArrayToBase64(r.payloadIv) : null]));
  const keys = await ctx.keys.get();
  const sealed = await Promise.all(records.map((r) => sealRecord(r, keys.key, SCORE_CODEC)));
  let pending = sealed.map((r) => ({ ...scoreToApi(r), if_payload_iv_b64: readIv.get(r.exerciseId) ?? null }));
  const changed: string[] = [];
  // The server writes all or nothing: drop the rows it named and send the rest once more; a second refusal skips them all.
  for (let attempt = 0; pending.length > 0; attempt++) {
    try {
      await ctx.api.put(`/exams/${idPart(examId)}/submissions/${idPart(submissionId)}/scores`, { scores: pending }); // NOSONAR: at most two rounds
      break;
    } catch (err: unknown) {
      const named = changedExercises(err);
      if (named === null) throw err;
      const drop = attempt > 0 || named.length === 0 ? new Set(pending.map((p) => p.exercise_id)) : new Set(named);
      changed.push(...pending.filter((p) => drop.has(p.exercise_id)).map((p) => p.exercise_id));
      pending = pending.filter((p) => !drop.has(p.exercise_id));
    }
  }
  return changed;
}

/** Exercises whose stamps on the scan add up to other points than the suggestion (the mark layer only, never the scan); empty without the scans:read permission. */
async function stampDisagreements(ctx: StudentContext, examId: string, subId: string, own: ExerciseRecord[], records: ExerciseScoreRecord[]) {
  if (!ctx.requested.has('scans:read') || studentScopeBlocked(ctx, 'scans:read')) return [];
  let strokes: VectorStroke[];
  try {
    strokes = await readStrokes(ctx, examId, subId);
  } catch {
    return [];
  }
  const out: { exercise_id: string; suggested: number; stamps: number }[] = [];
  for (const r of records) {
    const ex = own.find((e) => e.id === r.exerciseId);
    const stamps = ex ? recalculateAutoScores([ex], strokes.filter((s) => s.exerciseId === ex.id), {}, {}, {}).scoreInputs[ex.id] : null;
    if (stamps != null && r.score != null && stamps !== r.score) out.push({ exercise_id: r.exerciseId, suggested: r.score, stamps });
  }
  return out;
}

export function registerScoreTools(ctx: StudentContext): void {
  if (!ctx.requested.has('scores:write')) return;
  ctx.server.registerTool(
    'scores_suggest',
    {
      title: 'Suggest points for a submission',
      description: `Stores point SUGGESTIONS for free-text exercises of one submission. The teacher must confirm each one in the app before results can be shared or exported (EU AI Act high-risk use, GDPR Art. 22). Never for MC questions; never over points the teacher or the scan reader set or a confirmed suggestion; an unconfirmed suggestion may be replaced. Read results_get and the scan first. For exercises you mark on the scan with stamps (annotations_set), the stamps already give the points: do not suggest points for them here. ${LOCAL_ONLY}`,
      inputSchema: { exam_id: z.string(), submission_id: z.string(), suggestions: z.array(suggestion).min(1).max(50) },
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    (args) =>
      answer(ctx, 'scores_suggest', async () => {
        requireStudentScope(ctx, 'scores:write');
        requireStudentScope(ctx, 'results:read');
        const [{ exam, exercises }, sub, rows] = await Promise.all([loadExam(ctx, args.exam_id), loadSubmission(ctx, args.exam_id, args.submission_id), loadScores(ctx, ctx.keys, args.exam_id, args.submission_id)]);
        const { records, skipped } = planSuggestions(sub.id, new Map(exercisesOfRecord(exam, exercises, sub).map((ex) => [ex.id, ex])), rows, args.suggestions);
        const changed = new Set(await writeAgentRows(ctx, exam.id, sub.id, records, rows));
        for (const id of changed) skipped.push({ exercise_id: id, reason: CHANGED_MEANWHILE });
        const written = records.filter((r) => !changed.has(r.exerciseId));
        const differ = await stampDisagreements(ctx, exam.id, sub.id, exercisesOfRecord(exam, exercises, sub), written);
        return {
          suggested: written.map((r) => ({ exercise_id: r.exerciseId, points: r.score })),
          skipped: skipped.length ? skipped : undefined,
          warnings: differ.length ? differ.map((d) => ({ ...d, message: 'the stamps on the scan give other points; the grade page counts the stamps, so mark with stamps only, or remove them with annotations_set marks: []' })) : undefined,
          next: written.length ? 'The teacher confirms each suggestion in Examance (step "Check MC", AI point suggestions).' : undefined,
        };
      }),
  );
}
