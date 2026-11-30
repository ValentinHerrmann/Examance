/** Point suggestions of AI agents (issue #361, docs/dev/agent_bridge.md): a score row with `omrMeta.source === 'agent'` counts like an unchecked reading until the teacher confirms it, and results leave the app (result links, e-mail/Artemis delivery, grade export) only once every suggestion is confirmed. The server cannot see the source inside the sealed payload, so this is the only enforcement. */
import type { ExerciseScoreRecord, OmrScoreMeta } from '#lib/db/schema';
import { translate } from '#lib/i18n';
import { isMcQuestion } from './mcScore';
import type { VectorStroke } from './gradingStore';

type Meta = Pick<OmrScoreMeta, 'source' | 'reviewedAt'> | undefined;

/** The one definition of "a teacher has verified this score row" (an OMR reading or an agent suggestion). A re-run must never touch a row for which this is true (issue #32), and the dashboard/queues count by it. */
export function isScoreReviewed(omrMeta: Meta): boolean {
  return !!omrMeta && (omrMeta.source === 'manual' || !!omrMeta.reviewedAt);
}

export const isAgentSuggestion = (meta: Meta): boolean => meta?.source === 'agent';

/** An agent suggestion the teacher has not confirmed yet. */
export const isUnconfirmedAgentScore = (meta: Meta): boolean => isAgentSuggestion(meta) && !meta?.reviewedAt;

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

/** Confirming an exercise confirms every AI mark still on it; other marks stay as they are (same array when nothing changes). */
export function confirmAgentStrokes<T extends VectorStroke>(strokes: T[], exerciseId: string, at: string): T[] {
  if (!strokes.some((s) => s.exerciseId === exerciseId && isUnconfirmedAgentStroke(s))) return strokes;
  return strokes.map((s) => (s.exerciseId === exerciseId && isUnconfirmedAgentStroke(s) ? { ...s, confirmedAt: at } : s));
}

/** The layer after a save found it changed (412): the local marks, minus unconfirmed AI marks the agent removed since `base` was read, plus AI marks it added since. Teacher marks on the server are never taken over: this tab's are the teacher's latest. */
export function mergeAgentStrokes<T extends VectorStroke>(local: T[], base: readonly VectorStroke[], server: T[]): T[] {
  const idsOf = (list: readonly VectorStroke[]) => new Set(list.filter((s) => isAgentStroke(s) && s.id).map((s) => s.id));
  const baseIds = idsOf(base);
  const serverIds = idsOf(server);
  const localIds = idsOf(local);
  const kept = local.filter((s) => !(s.id && isUnconfirmedAgentStroke(s) && baseIds.has(s.id) && !serverIds.has(s.id)));
  const added = server.filter((s) => s.id && isAgentStroke(s) && !baseIds.has(s.id) && !localIds.has(s.id));
  return [...kept, ...added];
}

/** Defensive: storage doesn't enforce one score row per (submission, exercise) and a re-ingest can leave stale duplicates that would inflate totals. Keeps the last per exercise, preferring a manual correction over a raw OMR read. */
export function lastScorePerExercise<T extends Pick<ExerciseScoreRecord, 'exerciseId' | 'omrMeta'>>(rows: readonly T[]): Map<string, T> {
  const byExercise = new Map<string, T>();
  for (const row of rows) {
    if (byExercise.get(row.exerciseId)?.omrMeta?.source !== 'manual') byExercise.set(row.exerciseId, row);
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
