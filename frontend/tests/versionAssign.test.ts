import { describe, expect, it } from 'vitest';
import { retakeAssignments, versionSequence } from '#lib/exam/versionAssign';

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

describe('students of a new retake (#405)', () => {
  const st = (id: string, versionId?: string) => ({ pseudonymHmac: id, versionId });

  it('puts the chosen on the retake and unplanned others on the base version', () => {
    const changes = retakeAssignments([st('a'), st('b'), st('c', 'B')], new Set(['a']), 'N', 'A');
    expect(changes).toEqual(new Map([['a', 'N'], ['b', 'A']]));
  });

  it('leaves students who already hold the target untouched', () => {
    expect(retakeAssignments([st('a', 'N'), st('b', 'A')], new Set(['a']), 'N', 'A').size).toBe(0);
  });
});

describe('retakes of an exam that already has groups (#405)', () => {
  it('keeps unplanned students unplanned without a base version', () => {
    const changes = retakeAssignments([{ pseudonymHmac: 'a' }, { pseudonymHmac: 'b' }], new Set(['a']), 'N', null);
    expect(changes).toEqual(new Map([['a', 'N']]));
  });
});
