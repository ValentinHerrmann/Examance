/** What the server's record of the last writer means in the app (docs/dev/agent_bridge.md "Who wrote last"): a row an agent token wrote last opens as an open suggestion, so every existing gate applies, and the app's next save seals that. Confirmations from before stay beside it as locks the connector respects. Pure. */
import type { ExerciseScoreRecord, GradeEntryRecord, OmrScoreMeta, SubmissionRecord } from './schema';

/** A score as opened: its confirmations move into `earlierReview`, so the teacher is asked again and AI tools keep the points. */
export function openedAgentScore(row: ExerciseScoreRecord): ExerciseScoreRecord {
  const { agentTokenAt, ...score } = row;
  if (!agentTokenAt || row.decryptFailed) return row;
  const { reviewedAt, partsReviewedAt, earlierReview, ...meta }: OmrScoreMeta = score.omrMeta ?? { confidence: 'ambiguous', source: 'agent' };
  // Points of another source are never the agent's to replace, also once the row is a suggestion.
  const whole = reviewedAt ?? earlierReview?.row ?? (score.omrMeta?.source === 'agent' ? undefined : agentTokenAt);
  const parts = { ...earlierReview?.parts, ...partsReviewedAt };
  const held = { ...(whole ? { row: whole } : {}), ...(Object.keys(parts).length ? { parts } : {}) };
  return { ...score, omrMeta: { ...meta, source: 'agent', ...(Object.keys(held).length ? { earlierReview: held } : {}) } };
}

/** A grade as opened, with the same rule; its lock is `editedAt`, as for a suggestion the teacher changed. */
export function openedAgentEntry(row: GradeEntryRecord): GradeEntryRecord {
  const { agentTokenAt, ...entry } = row;
  if (!agentTokenAt || row.decryptFailed) return row;
  const { confirmedAt, ...agent } = entry.agent ?? { note: '', at: agentTokenAt, confirmedAt: agentTokenAt };
  const editedAt = agent.editedAt ?? confirmedAt;
  return { ...entry, agent: { ...agent, ...(editedAt ? { editedAt } : {}) } };
}

/** Marks an agent token wrote and the teacher has not looked through yet: the graded PDF waits for that. Per sheet, because a layer mixes marks of the teacher and the agent. */
export const isLayerUnchecked = (sub: Pick<SubmissionRecord, 'annotationAgentAt'>): boolean => !!sub.annotationAgentAt;
