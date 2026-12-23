/** The grade page's answer to a 412 on its annotation save (issue #361): an AI agent marked the scan while the page was open. Reads the server's layer and score rows; the page then shows the merged marks and saves once more on top of the new layer. */
import { parseStrokeLayer } from './strokeGeometry';
import { openAnnotation } from '#lib/db/dbEncryption';
import { isLayerUnchecked } from '#lib/db/agentWritten';
import type { ExerciseScoreRecord, SubmissionRecord } from '#lib/db/schema';
import { scoreRepository } from '#lib/repositories/scoreRepository';
import { submissionRepository } from '#lib/repositories/submissionRepository';
import { isUnconfirmedAgentScore, mergeAgentStrokes } from './agentSuggestions';
import type { VectorStroke } from './gradingStore';

export interface MergedLayer {
  /** The server's submission row: its annotation IV is the precondition of the next save. */
  fresh: SubmissionRecord;
  /** The server's marks: the base of the next merge. */
  serverStrokes: VectorStroke[];
  /** Local marks plus the agent's changes since `base`. */
  merged: VectorStroke[];
  /** Unconfirmed AI score rows that came with the new marks, so the next save keeps them unconfirmed (never as the teacher's points). */
  agentRows: ExerciseScoreRecord[];
}

/** An AI mark that arrives with a layer an agent token wrote last waits for the teacher, whatever it says itself. */
function withoutConfirmation(stroke: VectorStroke): VectorStroke {
  const { confirmedAt: _confirmedAt, ...open } = stroke;
  return open;
}

export async function mergeServerLayer(
  examId: string,
  submissionId: string,
  local: VectorStroke[],
  base: readonly VectorStroke[],
  keys: { sessionKey: CryptoKey; fallbackSessionKey: CryptoKey | null }
): Promise<MergedLayer> {
  const [fresh, rows] = await Promise.all([
    submissionRepository.getById(examId, submissionId, keys.sessionKey),
    scoreRepository.getBySubmissionId(examId, submissionId, keys.sessionKey),
  ]);
  if (!fresh) throw new Error('Scan data not found');
  let serverStrokes: VectorStroke[] = [];
  if (fresh.annotationCt && fresh.annotationIv) {
    const bytes = await openAnnotation(fresh.id, fresh.annotationCt, fresh.annotationIv, keys.sessionKey, keys.fallbackSessionKey);
    serverStrokes = parseStrokeLayer(bytes);
  }
  return {
    fresh,
    serverStrokes,
    merged: mergeAgentStrokes(local, base, isLayerUnchecked(fresh) ? serverStrokes.map(withoutConfirmation) : serverStrokes),
    agentRows: rows.filter((r) => r.submissionId === submissionId && isUnconfirmedAgentScore(r.omrMeta)),
  };
}
