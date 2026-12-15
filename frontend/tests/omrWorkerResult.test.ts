import { describe, expect, it, vi } from 'vitest';

// The worker module wires `self.onmessage` on import.
vi.stubGlobal('self', { postMessage: vi.fn() });
const { exerciseResult } = await import('../src/lib/workers/omrWorker');

describe('omrWorker exerciseResult', () => {
  const marked = [{ optionIndex: 0, state: 'marked' }] as never;

  // Regression (#462): an exercise missing from the answer key scored 0 with confidence 'high', so nobody was asked to check it.
  it('never reports a confident reading without an answer key', () => {
    expect(exerciseResult('ex-1', 0, marked, undefined, false)).toMatchObject({ score: 0, confidence: 'ambiguous' });
    const key = { exerciseId: 'ex-1', questionType: 'sc' as const, correctAnswers: [0], penalty: 0, maxPoints: 1 };
    expect(exerciseResult('ex-1', 0, marked, key, false)).toMatchObject({ confidence: 'high' });
  });
});
