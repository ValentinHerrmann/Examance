/** Point suggestions of AI agents (issue #361, docs/dev/agent_bridge.md): a score row with `omrMeta.source === 'agent'` counts like an unchecked reading until the teacher confirms it, and results leave the app (result links, e-mail/Artemis delivery, grade export) only once every suggestion is confirmed. The server cannot see the source inside the sealed payload, so this is the only enforcement. */
import type { ExerciseScoreRecord, OmrScoreMeta } from '#lib/db/schema';
import { translate } from '#lib/i18n';

type Meta = Pick<OmrScoreMeta, 'source' | 'reviewedAt'> | undefined;

export const isAgentSuggestion = (meta: Meta): boolean => meta?.source === 'agent';

/** An agent suggestion the teacher has not confirmed yet (`isScoreReviewed` for an agent row, without importing that module's DB). */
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
