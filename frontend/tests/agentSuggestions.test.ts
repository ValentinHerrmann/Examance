import { describe, expect, it } from 'vitest';
import type { ExerciseScoreRecord } from '../src/lib/db/schema';
import {
  UnconfirmedAgentScoresError,
  assertNoUnconfirmedAgentScores,
  countUnconfirmedAgentScores,
  hasUnconfirmedAgentScores,
  isUnconfirmedAgentScore,
} from '../src/lib/grading/agentSuggestions';

const meta = (source: 'omr' | 'manual' | 'agent', reviewedAt?: string) => ({ confidence: 'high', source, reviewedAt }) as ExerciseScoreRecord['omrMeta'];
const rows = (...metas: ExerciseScoreRecord['omrMeta'][]) => metas.map((omrMeta) => ({ omrMeta }));

describe('agent suggestions (issue #361)', () => {
  it('counts only agent rows without a confirmation', () => {
    expect(isUnconfirmedAgentScore(meta('agent'))).toBe(true);
    expect(isUnconfirmedAgentScore(meta('agent', 't'))).toBe(false);
    expect(isUnconfirmedAgentScore(meta('omr'))).toBe(false);
    expect(isUnconfirmedAgentScore(undefined)).toBe(false);
    expect(countUnconfirmedAgentScores(rows(meta('agent'), meta('agent', 't'), meta('omr'), undefined, meta('agent')))).toBe(2);
  });

  it('blocks every release path while a suggestion is open', () => {
    expect(hasUnconfirmedAgentScores(rows(meta('omr'), meta('agent', 't')))).toBe(false);
    expect(() => assertNoUnconfirmedAgentScores(rows(meta('agent', 't')))).not.toThrow();
    expect(() => assertNoUnconfirmedAgentScores(rows(meta('agent')))).toThrow(UnconfirmedAgentScoresError);
  });
});
