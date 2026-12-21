import { describe, it, expect } from 'vitest';
import { matchBoxesToOptions, mcCheckOwnsScore, mcOwnedExerciseIds } from '../src/lib/grading/mcBoxOptions';
import type { ExerciseRecord } from '../src/lib/db/schema';
import type { OmrScoreMeta } from '../src/lib/db/schema';

type Detections = NonNullable<OmrScoreMeta['detections']>;
type Bubble = Detections['bubbles'][number];

function bubble(optionIndex: number, extra: Partial<Bubble> = {}): Bubble {
  return { optionIndex, state: 'blank', rect: [0.1 * optionIndex, 0, 0.1 * optionIndex + 0.05, 0.05], ...extra };
}

function detections(bubbles: Bubble[]): Detections {
  return { pageIndex: 0, bubbles };
}

const exercise = { options: ['richtig', 'falsch', 'auch richtig'], correctAnswers: [0, 2] };

describe('matchBoxesToOptions', () => {
  it('pairs every box with its own option, in printed order', () => {
    const solid = bubble(2, { state: 'ambiguous', detectedState: 'ambiguous', reasons: ['solid'] });
    // Stored out of order on purpose: matching goes by optionIndex, never by array position.
    const result = matchBoxesToOptions(exercise, detections([solid, bubble(0, { state: 'marked' }), bubble(1)]));
    expect(result.mismatch).toBeNull();
    expect(result.options.map((o) => [o.index, o.text, o.isCorrect])).toEqual([
      [0, 'richtig', true],
      [1, 'falsch', false],
      [2, 'auch richtig', true],
    ]);
    expect(result.options[1].bubble?.reasons).toBeUndefined();
    expect(result.options[2].bubble).toBe(solid);
  });

  it('lists all options when the question has no detected boxes (failed detection)', () => {
    const result = matchBoxesToOptions(exercise, undefined);
    expect(result.mismatch).toBeNull();
    expect(result.options.map((o) => o.text)).toEqual(['richtig', 'falsch', 'auch richtig']);
    expect(result.options.every((o) => o.bubble === undefined)).toBe(true);
  });

  it('reports more boxes than options instead of dropping a box', () => {
    const stale = { options: ['richtig', 'falsch'], correctAnswers: [0] };
    const solid = bubble(2, { reasons: ['solid'] });
    const result = matchBoxesToOptions(stale, detections([bubble(0), bubble(1), solid]));
    expect(result.mismatch).toEqual({ boxes: 3, options: 2 });
    expect(result.options.map((o) => o.index)).toEqual([0, 1, 2]);
    expect(result.options.every((o) => o.text === null && !o.isCorrect)).toBe(true);
    expect(result.options[2].bubble).toBe(solid);
  });

  it('reports fewer boxes than options', () => {
    const result = matchBoxesToOptions(exercise, detections([bubble(0), bubble(1)]));
    expect(result.mismatch).toEqual({ boxes: 2, options: 3 });
    expect(result.options).toHaveLength(2);
  });

  it('reports a gap in the box numbering even when the counts agree', () => {
    const result = matchBoxesToOptions(exercise, detections([bubble(0), bubble(1), bubble(3)]));
    expect(result.mismatch).toEqual({ boxes: 3, options: 3 });
    expect(result.options.map((o) => o.index)).toEqual([0, 1, 3]);
  });

  it('reports duplicate box indices', () => {
    const result = matchBoxesToOptions(exercise, detections([bubble(0), bubble(1), bubble(1)]));
    expect(result.mismatch).toEqual({ boxes: 2, options: 3 });
  });
});

describe('mcCheckOwnsScore (issue #367)', () => {
  const exercise = { options: ['a', 'b', 'c'], correctAnswers: [0], questionType: 'mc' as const };
  const bubbles = (n: number) => ({ bubbles: Array.from({ length: n }, (_, optionIndex) => ({ optionIndex })) }) as never;

  it('locks a score read from matching boxes', () => {
    expect(mcCheckOwnsScore(exercise, { detections: bubbles(3) })).toBe(true);
  });

  it('leaves a score typable without a reading or with a box mismatch', () => {
    expect(mcCheckOwnsScore(exercise, undefined)).toBe(false);
    expect(mcCheckOwnsScore(exercise, { detections: bubbles(0) })).toBe(false);
    expect(mcCheckOwnsScore(exercise, { detections: bubbles(4) })).toBe(false);
  });
});

describe('mcOwnedExerciseIds (#461)', () => {
  const bubbles = (n: number) => ({ bubbles: Array.from({ length: n }, (_, optionIndex) => ({ optionIndex })) }) as never;
  const mc = { id: 'mc', options: ['a', 'b'], correctAnswers: [0], questionType: 'mc' } as unknown as ExerciseRecord;
  const open = { id: 'open', options: ['a', 'b'], correctAnswers: [0] } as unknown as ExerciseRecord;

  it('names only MC questions whose stored reading the MC check scores', () => {
    const rows = [
      { exerciseId: 'mc', omrMeta: { detections: bubbles(2) } as never },
      { exerciseId: 'open', omrMeta: { detections: bubbles(2) } as never },
      { exerciseId: 'gone', omrMeta: { detections: bubbles(2) } as never },
    ];
    expect([...mcOwnedExerciseIds([mc, open], rows)]).toEqual(['mc']);
    expect(mcOwnedExerciseIds([mc], [{ exerciseId: 'mc', omrMeta: { detections: bubbles(3) } as never }]).size).toBe(0);
  });
});
