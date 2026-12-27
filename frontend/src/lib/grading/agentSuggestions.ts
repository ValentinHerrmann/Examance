/** Point suggestions of AI agents (issue #361, docs/dev/agent_bridge.md): a score row with `omrMeta.source === 'agent'` counts like an unchecked reading until the teacher confirms it, and results leave the app (result links, e-mail/Artemis delivery, grade export) only once every suggestion is confirmed. The source lives inside the sealed payload; the server adds only when an agent token last wrote the row (`openedAgentScore`, `db/agentWritten.ts`), so the app enforces the rest. */
import type { ExerciseScoreRecord, OmrScoreMeta } from '#lib/db/schema';
import { translate } from '#lib/i18n';
import { isMcQuestion } from './mcScore';
import { exerciseParts, REST_KEY, restMax, type PartExercise } from './partScores';
import type { VectorStroke } from './gradingStore';

type Meta = Pick<OmrScoreMeta, 'source' | 'reviewedAt' | 'partsReviewedAt' | 'earlierReview'> | undefined;

/** The one definition of "a teacher has verified this score row" (an OMR reading or an agent suggestion). A re-run must never touch a row for which this is true (issue #32), and the dashboard/queues count by it. */
export function isScoreReviewed(omrMeta: Meta): boolean {
  return !!omrMeta && (omrMeta.source === 'manual' || !!omrMeta.reviewedAt);
}

export const isAgentSuggestion = (meta: Meta): boolean => meta?.source === 'agent';

/** An agent suggestion the teacher has not confirmed yet. */
export const isUnconfirmedAgentScore = (meta: Meta): boolean => isAgentSuggestion(meta) && !meta?.reviewedAt;

/** The keys an agent row with parts is confirmed by, one at a time: every part letter, plus the points outside the parts when there are any. Empty for an exercise without parts. */
export function agentPartKeys(ex: PartExercise & { questionType?: string }): string[] {
  const letters = exerciseParts(ex).map((p) => p.label);
  return letters.length > 0 && restMax(ex) > 0 ? [...letters, REST_KEY] : letters;
}

/** Whether one part of an agent row is confirmed (the whole row, or that part alone). */
export const isAgentPartConfirmed = (meta: Meta, key: string): boolean => !!meta?.reviewedAt || !!meta?.partsReviewedAt?.[key];

/** Whether AI tools must keep the points of an agent row, or of its part *key*: the teacher set or confirmed them, also before the agent's last write (`earlierReview`). */
export const isHeldFromAgent = (meta: Meta, key?: string): boolean =>
  !!meta?.reviewedAt || !!meta?.earlierReview?.row || (key !== undefined && !!(meta?.partsReviewedAt?.[key] ?? meta?.earlierReview?.parts?.[key]));

/** The parts of an agent row AI tools must keep, set or confirmed now or before. */
export const partsHeldFromAgent = (meta: Meta): string[] => Object.keys({ ...meta?.earlierReview?.parts, ...meta?.partsReviewedAt });

/** An agent suggestion whose part *key* the teacher has not confirmed yet. */
export const isUnconfirmedAgentPart = (meta: Meta, key: string): boolean => isAgentSuggestion(meta) && !isAgentPartConfirmed(meta, key);

/** *meta* with part *key* confirmed at *at*; the row counts as confirmed (`reviewedAt`) once every one of *keys* is. */
export function confirmAgentPart<M extends NonNullable<Meta>>(meta: M, key: string, keys: readonly string[], at: string): M {
  if (isAgentPartConfirmed(meta, key)) return meta;
  const partsReviewedAt = { ...meta.partsReviewedAt, [key]: at };
  const done = keys.every((k) => partsReviewedAt[k]);
  return { ...meta, partsReviewedAt, ...(done ? { reviewedAt: at } : {}) };
}

/** What an exercise pass's unit confirms: one part (a part unit of an exercise with parts), else the whole row (undefined). */
export function agentUnitPart(ex: PartExercise & { questionType?: string }, partKey: string | null): { key: string; keys: string[] } | undefined {
  const keys = agentPartKeys(ex);
  return partKey !== null && keys.includes(partKey) ? { key: partKey, keys } : undefined;
}

/** Whether the unit's AI suggestion is still open: its part, or the whole row. */
export const isUnconfirmedAgentUnit = (meta: Meta, part: { key: string } | undefined): boolean =>
  part ? isUnconfirmedAgentPart(meta, part.key) : isUnconfirmedAgentScore(meta);

export function countUnconfirmedAgentScores(rows: readonly Pick<ExerciseScoreRecord, 'omrMeta'>[]): number {
  return rows.filter((row) => isUnconfirmedAgentScore(row.omrMeta)).length;
}

/** The one gate for releasing results: true while any agent suggestion waits for confirmation. */
export function hasUnconfirmedAgentScores(rows: readonly Pick<ExerciseScoreRecord, 'omrMeta'>[]): boolean {
  return rows.some((row) => isUnconfirmedAgentScore(row.omrMeta));
}

/** Thrown by every release path (sharing, delivery, export) while suggestions are open; the message names how many. */
export class UnconfirmedAgentScoresError extends Error {
  constructor(readonly count: number) {
    super(translate('grading.agent.releaseBlocked', { count }));
    this.name = 'UnconfirmedAgentScoresError';
  }
}

export function assertNoUnconfirmedAgentScores(rows: readonly Pick<ExerciseScoreRecord, 'omrMeta'>[]): void {
  const count = countUnconfirmedAgentScores(rows);
  if (count > 0) throw new UnconfirmedAgentScoresError(count);
}

type StrokeMeta = Pick<VectorStroke, 'source' | 'confirmedAt'>;

export const isAgentStroke = (stroke: StrokeMeta): boolean => stroke.source === 'agent';

/** An AI mark whose exercise the teacher has not confirmed yet: drawn orange, kept out of every PDF and link. */
export const isUnconfirmedAgentStroke = (stroke: StrokeMeta): boolean => isAgentStroke(stroke) && !stroke.confirmedAt;

/** A mark the teacher rewrote is the teacher's own from then on: no longer an AI mark (issue #394); a move keeps it one, or it would be confirmed silently. */
export function adoptStroke<T extends VectorStroke>(stroke: T): T {
  if (!isAgentStroke(stroke)) return stroke;
  const { source: _source, id: _id, confirmedAt: _confirmedAt, ...own } = stroke;
  return own as T;
}

/** Confirming an exercise confirms every AI mark still on it; with *part* only that part's marks (marks without a part go with `REST_KEY` or the row's last part, `withUnparted`). Other marks stay as they are (same array when nothing changes). */
export function confirmAgentStrokes<T extends VectorStroke>(strokes: T[], exerciseId: string, at: string, part?: { label: string; withUnparted: boolean }): T[] {
  const hit = (s: T) =>
    s.exerciseId === exerciseId && isUnconfirmedAgentStroke(s) && (!part || (s.partLabel ? s.partLabel === part.label : part.withUnparted));
  if (!strokes.some(hit)) return strokes;
  return strokes.map((s) => (hit(s) ? { ...s, confirmedAt: at } : s));
}

/** The layer after a save found it changed (412): the local marks, minus unconfirmed AI marks the agent removed since `base` was read, plus AI marks it added since; a mark confirmed on either side is confirmed. Teacher marks on the server are never taken over: this tab's are the teacher's latest. */
export function mergeAgentStrokes<T extends VectorStroke>(local: T[], base: readonly VectorStroke[], server: T[]): T[] {
  const idsOf = (list: readonly VectorStroke[]) => new Set(list.filter((s) => isAgentStroke(s) && s.id).map((s) => s.id));
  const baseIds = idsOf(base);
  const serverIds = idsOf(server);
  const localIds = idsOf(local);
  const kept = local.filter((s) => !(s.id && isUnconfirmedAgentStroke(s) && baseIds.has(s.id) && !serverIds.has(s.id)));
  const confirmed = new Map(server.flatMap((s) => (s.id && isAgentStroke(s) && s.confirmedAt ? [[s.id, s.confirmedAt] as const] : [])));
  const added = server.filter((s) => s.id && isAgentStroke(s) && !baseIds.has(s.id) && !localIds.has(s.id));
  const withConfirmation = (s: T): T => (s.id && isUnconfirmedAgentStroke(s) && confirmed.has(s.id) ? { ...s, confirmedAt: confirmed.get(s.id) } : s);
  return [...kept.map(withConfirmation), ...added];
}

/** Defensive: storage doesn't enforce one score row per (submission, exercise) and a re-ingest can leave stale duplicates that would inflate totals. Keeps the last per exercise, preferring a manual correction over a raw OMR read. */
export function lastScorePerExercise<T extends Pick<ExerciseScoreRecord, 'exerciseId' | 'omrMeta'>>(rows: readonly T[]): Map<string, T> {
  const byExercise = new Map<string, T>();
  for (const row of rows) {
    // A later raw read never replaces a held manual correction; a later manual one does.
    if (row.omrMeta?.source === 'manual' || byExercise.get(row.exerciseId)?.omrMeta?.source !== 'manual') byExercise.set(row.exerciseId, row);
  }
  return byExercise;
}

/** One agent suggestion as the Verify step's AI queue lists it; `onMc` flags one on an MC question (the connector refuses those, so it got there by accident). */
export interface AgentSuggestionItem {
  submissionId: string;
  exerciseId: string;
  studentLabel: string;
  exerciseLabel: string;
  score?: number;
  partScores?: Record<string, number | null>;
  note?: string;
  reviewedAt?: string;
  onMc: boolean;
}

type ScoreRowLike = Pick<ExerciseScoreRecord, 'exerciseId' | 'score' | 'partScores' | 'omrMeta'>;
type ExerciseLike = { id: string; title?: string; name?: string; questionType?: string };

/** Every live agent row of the exam, open ones first, in submission order; `labels[i]` names `submissions[i]`. */
export function collectAgentSuggestions(
  submissions: readonly { id: string }[],
  labels: readonly string[],
  scoresBySubmission: ReadonlyMap<string, readonly ScoreRowLike[]>,
  exerciseById: ReadonlyMap<string, ExerciseLike>
): AgentSuggestionItem[] {
  const items: AgentSuggestionItem[] = [];
  submissions.forEach((sub, i) => {
    // One row per exercise, as the MC queues count: a stale duplicate must neither repeat a key nor stand in for the live row.
    for (const sc of lastScorePerExercise(scoresBySubmission.get(sub.id) ?? []).values()) {
      if (!isAgentSuggestion(sc.omrMeta)) continue;
      const ex = exerciseById.get(sc.exerciseId);
      items.push({
        submissionId: sub.id,
        exerciseId: sc.exerciseId,
        studentLabel: labels[i] ?? '',
        exerciseLabel: ex?.title || ex?.name || '',
        ...(sc.score === undefined ? {} : { score: sc.score }),
        ...(sc.partScores ? { partScores: sc.partScores } : {}),
        ...(sc.omrMeta?.agentNote ? { note: sc.omrMeta.agentNote } : {}),
        ...(sc.omrMeta?.reviewedAt ? { reviewedAt: sc.omrMeta.reviewedAt } : {}),
        onMc: ex ? isMcQuestion(ex) : false,
      });
    }
  });
  return [...items.filter((it) => !it.reviewedAt), ...items.filter((it) => it.reviewedAt)];
}

/** The teacher set these points of an open suggestion (the whole row, or part *key*): AI tools keep them, the suggestion stays open. */
export function heldFromAgent<T extends NonNullable<Meta>>(meta: T, key?: string, at = new Date().toISOString()): T {
  if (!isAgentSuggestion(meta) || isHeldFromAgent(meta, key)) return meta;
  const held = meta.earlierReview;
  return { ...meta, earlierReview: key === undefined ? { ...held, row: at } : { ...held, parts: { ...held?.parts, [key]: at } } };
}
