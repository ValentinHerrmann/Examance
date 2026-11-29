import { describe, expect, it } from 'vitest';
import { versionSequence } from '#lib/exam/versionAssign';

describe('assigning versions to many students (issues #339, #348)', () => {
  it('alternates in list order', () => {
    expect(versionSequence(5, ['A', 'B'], 'alternate')).toEqual(['A', 'B', 'A', 'B', 'A']);
  });

  it('splits into blocks, the first ones longer', () => {
    expect(versionSequence(7, ['A', 'B', 'C'], 'blocks')).toEqual(['A', 'A', 'A', 'B', 'B', 'C', 'C']);
  });

  it('shuffles randomly but keeps the split even', () => {
    const seq = versionSequence(9, ['A', 'B', 'C'], 'random');
    expect(seq).toHaveLength(9);
    for (const id of ['A', 'B', 'C']) expect(seq.filter((v) => v === id)).toHaveLength(3);
  });

  it('gives nothing without versions or students', () => {
    expect(versionSequence(3, [], 'alternate')).toEqual([]);
    expect(versionSequence(0, ['A'], 'blocks')).toEqual([]);
  });
});
