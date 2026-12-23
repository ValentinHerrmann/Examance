/** Points the teacher changed over an open AI suggestion (typed, drawn, imported, MC box) stay through further suggestions, and the suggestion stays open (docs/dev/agent_bridge.md "Points the teacher set"). */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExerciseRecord, ExerciseScoreRecord, OmrScoreMeta, SubmissionRecord } from '#lib/db/schema';
import { isUnconfirmedAgentScore } from '#lib/grading/agentSuggestions';
import { gradingStore, type VectorStroke } from '#lib/grading/gradingStore';
import { applyMcCorrection } from '#lib/grading/mcScore';
import { applyStampScores, resetPart, setPart, setTotal } from '#lib/grading/scoreEdits';
import { saveSubmissionScores } from '#lib/grading/scoreService';
import { scoreRepository } from '#lib/repositories/scoreRepository';
import { blockedExercise, blockedPart, planSuggestions } from '../bridge/tools/scores';

vi.mock('#lib/repositories/scoreRepository', () => ({ scoreRepository: { saveMany: vi.fn(), deleteOne: vi.fn(), getBySubmissionId: vi.fn() } }));
vi.mock('#lib/repositories/submissionRepository', () => ({ submissionRepository: { save: vi.fn() } }));

const PART = (n: string) => String.raw`\begin{Teilaufgabe}{${n}}\BE\BE\end{Teilaufgabe}`;
const WHOLE = { id: 'w', maxPoints: 5, questionType: 'free_text', latexBody: 'x' } as unknown as ExerciseRecord;
const PARTS = { id: 'x', maxPoints: 4, questionType: 'free_text', latexBody: PART('A') + PART('B') } as unknown as ExerciseRecord;
const META: OmrScoreMeta = { source: 'agent', confidence: 'high' };

const metaOf = (id: string) => gradingStore.getState().mcState[id].omrMeta!;
const rowOf = (id: string, score: number, partScores?: Record<string, number>) => ({ id: 'r', submissionId: 's', exerciseId: id, score, partScores, omrMeta: metaOf(id) }) as ExerciseScoreRecord;
const stamp = (exerciseId: string, partLabel?: string) => ({ tool: 'check_full', points: [{ x: 1, y: 1 }], color: 'red', exerciseId, partLabel }) as VectorStroke;

beforeEach(() => {
  vi.clearAllMocks();
  gradingStore.reset();
  gradingStore.setScoresSubmissionId('s');
  gradingStore.setMcState({ w: { selectedOptions: [], omrMeta: META }, x: { selectedOptions: [], omrMeta: META } });
});

describe('points the teacher typed over an open suggestion', () => {
  it('keep a total, still to be confirmed', () => {
    setTotal(WHOLE, 1.5);
    expect(isUnconfirmedAgentScore(metaOf('w'))).toBe(true);
    expect(blockedExercise(WHOLE, rowOf('w', 1.5))).toMatch(/set or confirmed/);
  });

  it('keep one part, the other stays open for the agent', () => {
    setPart(PARTS, 'a', 1);
    const row = rowOf('x', 3, { a: 1, b: 2 });
    expect(blockedPart(row, 'b')).toBeNull();
    const plan = planSuggestions('s', new Map([['x', PARTS]]), [row], [{ exercise_id: 'x', part_scores: { a: 2, b: 0 }, confidence: 'sure', note: 'n' }]);
    expect(plan.records[0].partScores).toEqual({ a: 1, b: 0 });
  });

  it('are not a cleared field', () => {
    setTotal(WHOLE, null);
    setPart(PARTS, 'a', null);
    resetPart(PARTS, 'b');
    expect([metaOf('w'), metaOf('x')]).toEqual([META, META]);
  });

  it('keep a value from the score grid or a paste, not one saved unchanged', async () => {
    const existing = new Map([['w', { ...rowOf('w', 3), exerciseId: 'w' }]]);
    const saved = async (value: number) => {
      await saveSubmissionScores('e', { id: 's' } as SubmissionRecord, ['w'], new Map([['w', value]]), { existing });
      return vi.mocked(scoreRepository.saveMany).mock.lastCall![2][0];
    };
    expect(blockedExercise(WHOLE, await saved(2))).toMatch(/^already_confirmed/);
    expect(blockedExercise(WHOLE, await saved(3))).toBeNull();
  });
});

describe('points the teacher changed with marks', () => {
  it('keep the total of an exercise without parts', () => {
    applyStampScores([WHOLE, PARTS], [stamp('w')], true);
    expect(blockedExercise(WHOLE, rowOf('w', 1))).toMatch(/^already_confirmed/);
    // Nothing changed on the other exercise.
    expect(metaOf('x')).toEqual(META);
  });

  it('keep only the part that was marked', () => {
    gradingStore.setPartInputs({ x: { a: 1, b: 1 } });
    applyStampScores([WHOLE, PARTS], [stamp('x', 'a'), stamp('x', 'b'), stamp('x', 'b')], true);
    const row = rowOf('x', 3, { a: 1, b: 2 });
    expect(blockedPart(row, 'a')).toBeNull();
    expect(blockedPart(row, 'b')).toMatch(/^already_confirmed/);
  });

  it('hold nothing when the sheet loads or takes over marks of the agent', () => {
    applyStampScores([WHOLE, PARTS], [stamp('w'), stamp('x', 'a')], false);
    expect(gradingStore.getState().scoreInputs.w).toBe(1);
    expect([metaOf('w'), metaOf('x')]).toEqual([META, META]);
  });

  it('hold nothing when erasing leaves no points', () => {
    applyStampScores([WHOLE], [stamp('w')], false);
    applyStampScores([WHOLE], [], true);
    expect(metaOf('w')).toEqual(META);
  });
});

it('a corrected MC box is the teacher\'s own reading', () => {
  const res = applyMcCorrection('mc', [1], 2, [2], 0, 3, { omrMeta: META, storedScore: 0 });
  expect(blockedExercise(WHOLE, { ...rowOf('w', res.nextScore), omrMeta: res.nextOmrMeta, selectedOptions: res.nextSelectedOptions })).toMatch(/^already_confirmed/);
});
