import { describe, expect, it } from 'vitest';
import type { ExerciseScoreRecord } from '../src/lib/db/schema';
import {
  UnconfirmedAgentScoresError,
  assertNoUnconfirmedAgentScores,
  collectAgentSuggestions,
  isScoreReviewed,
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

describe('the Verify step\'s AI queue (issue #361)', () => {
  const exercises = new Map([
    ['ex-text', { id: 'ex-text', title: 'Essay', questionType: 'free_text' }],
    ['ex-mc', { id: 'ex-mc', title: 'Quiz', questionType: 'mc' }],
  ]);
  const scores = new Map([
    ['s1', [
      { exerciseId: 'ex-text', score: 3, omrMeta: { ...meta('agent', 't'), agentNote: 'ok' } },
      { exerciseId: 'ex-mc', score: 1, omrMeta: meta('agent') },
    ]],
    ['s2', [
      { exerciseId: 'ex-text', partScores: { a: 1, b: null }, omrMeta: meta('agent') },
      { exerciseId: 'ex-mc', score: 2, omrMeta: meta('omr') },
    ]],
  ]) as Map<string, Pick<ExerciseScoreRecord, 'exerciseId' | 'score' | 'partScores' | 'omrMeta'>[]>;

  it('lists every agent row, open ones first, and flags one on an MC question', () => {
    const items = collectAgentSuggestions([{ id: 's1' }, { id: 's2' }], ['Anna', 'Ben'], scores, exercises);
    expect(items.map((i) => [i.studentLabel, i.exerciseId, Boolean(i.reviewedAt)])).toEqual([
      ['Anna', 'ex-mc', false],
      ['Ben', 'ex-text', false],
      ['Anna', 'ex-text', true],
    ]);
    expect(items[0].onMc).toBe(true);
    expect(items[1].score).toBeUndefined();
    expect(items[2].note).toBe('ok');
  });

  it('lists a submission and exercise once, and never a stale agent row behind a teacher correction', () => {
    const dupes = new Map([
      ['s1', [
        { exerciseId: 'ex-text', score: 1, omrMeta: meta('agent') },
        { exerciseId: 'ex-text', score: 2, omrMeta: meta('agent') },
      ]],
      ['s2', [
        { exerciseId: 'ex-text', score: 4, omrMeta: meta('manual') },
        { exerciseId: 'ex-text', score: 1, omrMeta: meta('agent') },
      ]],
    ]) as Map<string, Pick<ExerciseScoreRecord, 'exerciseId' | 'score' | 'partScores' | 'omrMeta'>[]>;
    const items = collectAgentSuggestions([{ id: 's1' }, { id: 's2' }], ['Anna', 'Ben'], dupes, exercises);
    expect(items.map((i) => [i.submissionId, i.score])).toEqual([['s1', 2]]);
  });

  it('treats a confirmed agent row as reviewed and an open one as not', () => {
    expect(isScoreReviewed(meta('agent'))).toBe(false);
    expect(isScoreReviewed(meta('agent', 't'))).toBe(true);
    expect(isScoreReviewed(meta('manual'))).toBe(true);
  });
});
