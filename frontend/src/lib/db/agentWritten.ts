/** What the server's record of the last writer means in the app (docs/dev/agent_bridge.md "Who wrote last"): a row an agent token wrote last opens as an open suggestion whatever its sealed content says, so every existing gate applies; the app's next save seals that and clears the time. Pure. */
import type { ExerciseScoreRecord, GradeEntryRecord, SubmissionRecord } from './schema';

/** A score as opened; the parts of an agent row are open again too, since the server cannot tell a kept confirmation from a new one. */
export function openedAgentScore(row: ExerciseScoreRecord): ExerciseScoreRecord {
  const { agentTokenAt, ...score } = row;
  if (!agentTokenAt || row.decryptFailed) return row;
  const { reviewedAt: _reviewedAt, partsReviewedAt: _partsReviewedAt, ...meta } = score.omrMeta ?? { confidence: 'ambiguous' as const };
  return { ...score, omrMeta: { ...meta, source: 'agent' } };
}

/** A grade as opened, with the same rule; its confirmation is per student. */
export function openedAgentEntry(row: GradeEntryRecord): GradeEntryRecord {
  const { agentTokenAt, ...entry } = row;
  if (!agentTokenAt || row.decryptFailed) return row;
  const { confirmedAt: _confirmedAt, ...agent } = entry.agent ?? { note: '', at: agentTokenAt };
  return { ...entry, agent };
}

/** Marks an agent token wrote last and the teacher has not looked through yet: the graded PDF waits for that. Per sheet, because a layer mixes marks of the teacher and the agent. */
export const isLayerUnchecked = (sub: Pick<SubmissionRecord, 'annotationAgentAt'>): boolean => !!sub.annotationAgentAt;
