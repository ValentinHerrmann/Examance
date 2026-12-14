import { describe, it, expect } from 'vitest';
import { commitStagedGroup, idsChanged, standaloneSelection, type McGroupDraft } from '../src/lib/exam/mcGroupStaging';

const groups: McGroupDraft[] = [
  { id: 'g1', title: 'A', scoringText: 's', memberIds: ['q1', 'q2'] },
  { id: 'g2', title: 'B', scoringText: 's', memberIds: ['q3'] },
];

describe('commitStagedGroup (#175: applying the dialog adds the staged group)', () => {
  it('returns null when nothing is staged for a new group', () => {
    expect(commitStagedGroup(groups, { editingId: null, staged: [], title: 'T', scoringText: 'S' })).toBeNull();
  });

  it('removes the edited group once all its questions were unstaged', () => {
    const res = commitStagedGroup(groups, { editingId: 'g1', staged: [], title: 'A', scoringText: 's' });
    expect(res?.groups.map((g) => g.id)).toEqual(['g2']);
    expect(res?.memberIds).toEqual([]);
    expect([...(res?.previousMemberIds ?? [])]).toEqual(['q1', 'q2']);
  });

  it('creates a new group with the staged order', () => {
    const res = commitStagedGroup(groups, { editingId: null, staged: ['q5', 'q4'], title: 'T', scoringText: 'S' }, () => 'new');
    expect(res?.groups).toHaveLength(3);
    expect(res?.groups[2]).toEqual({ id: 'new', title: 'T', scoringText: 'S', memberIds: ['q5', 'q4'] });
    expect(res?.memberIds).toEqual(['q5', 'q4']);
    expect([...(res?.previousMemberIds ?? [])]).toEqual([]);
  });

  it('updates the edited group in place and reports its previous members', () => {
    const res = commitStagedGroup(groups, { editingId: 'g1', staged: ['q2', 'q6'], title: 'A2', scoringText: 'S' });
    expect(res?.groups.map((g) => g.id)).toEqual(['g1', 'g2']);
    expect(res?.groups[0]).toMatchObject({ title: 'A2', memberIds: ['q2', 'q6'] });
    expect([...(res?.previousMemberIds ?? [])]).toEqual(['q1', 'q2']);
  });
});

describe('idsChanged', () => {
  it('is false for equal ordered lists', () => {
    expect(idsChanged([], [])).toBe(false);
    expect(idsChanged(['q1', 'q2'], ['q1', 'q2'])).toBe(false);
  });

  it('is true for additions, removals and reorders', () => {
    expect(idsChanged(['q1'], [])).toBe(true);
    expect(idsChanged(['q1'], ['q1', 'q2'])).toBe(true);
    expect(idsChanged(['q2', 'q1'], ['q1', 'q2'])).toBe(true);
  });
});

// Regression (#466): Apply rebuilt the selection from the library list only, silently unlinking exam exercises missing from it.
describe('standaloneSelection', () => {
  const library = [{ id: 'a', name: 'lib A' }, { id: 'b', name: 'lib B' }];
  const linked = [{ id: 'a', name: 'old A' }, { id: 'trashed', name: 'kept' }, { id: 'q1', name: 'member' }];

  it('keeps a linked exercise that the library list lacks', () => {
    const res = standaloneSelection(['trashed', 'a', 'q1', 'b'], new Set(['q1']), library, linked);
    expect(res).toEqual([
      { id: 'trashed', name: 'kept', orderIndex: 1 },
      { id: 'a', name: 'lib A', orderIndex: 2 },
      { id: 'b', name: 'lib B', orderIndex: 3 },
    ]);
  });

  it('drops an id known to neither list', () => {
    expect(standaloneSelection(['gone'], new Set(), library, linked)).toEqual([]);
  });
});
