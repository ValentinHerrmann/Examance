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
  agentPartKeys,
  agentUnitPart,
  confirmAgentPart,
  confirmAgentStrokes,
  isUnconfirmedAgentPart,
  isUnconfirmedAgentUnit,
  lastScorePerExercise,
} from '../src/lib/grading/agentSuggestions';
import type { VectorStroke } from '../src/lib/grading/gradingStore';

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

// Issue #237: AI suggestions of an exercise with parts were only confirmable all at once.
describe('agent suggestions per part', () => {
  const twoParts = { id: 'ex', maxPoints: 5, latexBody: String.raw`\begin{Teilaufgabe}{Eins}\BE\BE\end{Teilaufgabe}
\begin{Teilaufgabe}{Zwei}\BE\BE\BE\end{Teilaufgabe}` };
  const withRest = { ...twoParts, maxPoints: 6 };
  const open = { confidence: 'high', source: 'agent' } as NonNullable<ExerciseScoreRecord['omrMeta']>;

  it('confirms by part letter, plus the points outside the parts when there are any', () => {
    expect(agentPartKeys(twoParts)).toEqual(['a', 'b']);
    expect(agentPartKeys(withRest)).toEqual(['a', 'b', '_']);
    expect(agentPartKeys({ id: 'p', maxPoints: 2, latexBody: 'x' })).toEqual([]);
  });

  it('confirms one part and keeps the row open until every part is', () => {
    const one = confirmAgentPart(open, 'a', ['a', 'b'], 't1');
    expect(isUnconfirmedAgentPart(one, 'a')).toBe(false);
    expect(isUnconfirmedAgentPart(one, 'b')).toBe(true);
    expect(isUnconfirmedAgentScore(one)).toBe(true);
    const both = confirmAgentPart(one, 'b', ['a', 'b'], 't2');
    expect(both.reviewedAt).toBe('t2');
    expect(isUnconfirmedAgentScore(both)).toBe(false);
    expect(hasUnconfirmedAgentScores([{ omrMeta: one }])).toBe(true);
  });

  it('decides what a pass unit confirms', () => {
    expect(agentUnitPart(twoParts, 'a')).toEqual({ key: 'a', keys: ['a', 'b'] });
    expect(agentUnitPart(twoParts, null)).toBeUndefined();
    const one = confirmAgentPart(open, 'a', ['a', 'b'], 't');
    expect(isUnconfirmedAgentUnit(one, { key: 'a' })).toBe(false);
    expect(isUnconfirmedAgentUnit(one, undefined)).toBe(true);
  });

  it('confirms only the marks of that part, the unparted ones with the rest', () => {
    const strokes = [
      { exerciseId: 'ex', partLabel: 'a', source: 'agent' },
      { exerciseId: 'ex', partLabel: 'b', source: 'agent' },
      { exerciseId: 'ex', source: 'agent' },
    ] as VectorStroke[];
    const a = confirmAgentStrokes(strokes, 'ex', 't', { label: 'a', withUnparted: false });
    expect(a.map((s) => !!s.confirmedAt)).toEqual([true, false, false]);
    const rest = confirmAgentStrokes(strokes, 'ex', 't', { label: '_', withUnparted: true });
    expect(rest.map((s) => !!s.confirmedAt)).toEqual([false, false, true]);
    expect(confirmAgentStrokes(strokes, 'ex', 't').every((s) => s.confirmedAt)).toBe(true);
  });
});

describe('adoptStroke (issue #394)', () => {
  it('makes a moved or rewritten AI mark the teacher\'s own', async () => {
    const { adoptStroke } = await import('../src/lib/grading/agentSuggestions');
    const ai = { tool: 'text' as const, points: [{ x: 1, y: 2 }], color: '#ef4444', text: 'x', id: 'a1', source: 'agent' as const };
    const own = adoptStroke(ai);
    expect(own.source).toBeUndefined();
    expect(own.id).toBeUndefined();
    expect(own.text).toBe('x');
    const teacher = { tool: 'wf' as const, points: [{ x: 0, y: 0 }], color: '#ef4444' };
    expect(adoptStroke(teacher)).toBe(teacher);
  });
});

describe('lastScorePerExercise', () => {
  const row = (id: string, source: 'omr' | 'manual') => ({ id, exerciseId: 'e1', omrMeta: meta(source) });

  it('keeps the last row, a manual correction over any later raw read', () => {
    expect(lastScorePerExercise([row('a', 'omr'), row('b', 'omr')]).get('e1')?.id).toBe('b');
    expect(lastScorePerExercise([row('a', 'manual'), row('b', 'omr')]).get('e1')?.id).toBe('a');
    expect(lastScorePerExercise([row('a', 'omr'), row('b', 'manual'), row('c', 'omr')]).get('e1')?.id).toBe('b');
  });

  it('lets a later manual correction win over an earlier one', () => {
    expect(lastScorePerExercise([row('a', 'manual'), row('b', 'manual')]).get('e1')?.id).toBe('b');
  });
});
