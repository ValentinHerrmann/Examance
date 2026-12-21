import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { ExerciseGroup } from '../src/lib/exercise-library/groupExercises';

const patch = vi.fn(async (_path: string, _body: unknown) => ({}));
const update = vi.fn(async (_id: string, _body: unknown) => {});
vi.mock('../src/lib/api/client', () => ({ api: { patch: (path: string, body: unknown) => patch(path, body) } }));
vi.mock('../src/lib/repositories/exerciseRepository', () => ({ exerciseRepository: { update: (id: string, body: unknown) => update(id, body) } }));

const { groupMetadataPayload, saveGroupMetadata } = await import('../src/lib/exercise-library/saveGroupMetadata');

const group = (groupId: string): ExerciseGroup =>
  ({ groupId, name: 'A', topicTag: 't', maxPoints: 1, minPoints: 1, variants: new Map(), allMembers: [{ ex: { id: 'x1' } }, { ex: { id: 'x2' } }] }) as unknown as ExerciseGroup;

beforeEach(() => vi.clearAllMocks());

describe('groupMetadataPayload', () => {
  it('sends only the given fields', () => {
    expect(groupMetadataPayload({ grade: '8' })).toEqual({ grade: '8' });
  });

  // Regression: the group dialog sent null for an emptied grade, which the server reads as "leave alone".
  it('clears grade and subject with an empty string, not null', () => {
    expect(groupMetadataPayload({ grade: ' ', subject: '' })).toEqual({ grade: '', subject: '' });
  });

  it('falls back to the default topic', () => {
    expect(groupMetadataPayload({ topicTag: '' })).toEqual({ topic_tag: '_General' });
  });
});

describe('saveGroupMetadata (#465)', () => {
  it('writes only the group, never whole member records from a snapshot', async () => {
    await saveGroupMetadata(group('g1'), { name: 'B' });
    expect(patch).toHaveBeenCalledExactlyOnceWith('/exercises/groups/g1', { name: 'B' });
    expect(update).not.toHaveBeenCalled();
  });

  it('patches only the metadata of each member of a group without a server row', async () => {
    await saveGroupMetadata(group('name:A'), { grade: '9' });
    expect(patch).not.toHaveBeenCalled();
    expect(update.mock.calls).toEqual([['x1', { grade: '9' }], ['x2', { grade: '9' }]]);
  });
});
