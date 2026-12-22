import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GradeItemRecord } from '../src/lib/db/schema';

const state = vi.hoisted(() => ({ calls: [] as string[], fail: '', stored: [] as unknown[] }));
const log = (name: string) => async (arg: { id?: string; courseId?: string; group?: string } | string) => {
  state.calls.push(typeof arg === 'string' ? `${name} ${arg}` : `${name} ${arg.id ?? arg.group}`);
  if (state.fail === name) throw new Error('offline');
};
vi.mock('#lib/sharing/sheetShare', () => ({ revokeSheetUse: (i: GradeItemRecord) => log('revoke')(i) }));
vi.mock('#lib/gradebook/teamSignupSync', () => ({ closeSignup: (u: { group: string }) => log('close')(u) }));
vi.mock('#lib/repositories/gradebookRepository', () => ({
  gradeItemRepository: { delete: (id: string) => log('delete')(id), getByCourse: async () => state.stored },
}));

const { deleteGradeColumn, deleteItemPage } = await import('../src/lib/gradebook/deleteGradeItems');

const column = (id: string, over: Partial<GradeItemRecord> = {}) => ({ id, courseId: 'c', rubricGroup: 'g', rubric: {}, ...over }) as GradeItemRecord;

describe('deleting a criterion sheet use', () => {
  beforeEach(() => {
    state.calls = [];
    state.fail = '';
    state.stored = [];
  });

  it('ends the result links and the sign-up link before the first column goes', async () => {
    await deleteItemPage([column('a'), column('b')], 'C');
    expect(state.calls).toEqual(['revoke a', 'close g', 'delete a', 'delete b']);
  });

  it.each(['revoke', 'close'])('deletes nothing when "%s" fails', async (step) => {
    state.fail = step;
    await expect(deleteItemPage([column('a')], 'C')).rejects.toThrow('offline');
    expect(state.calls.some((c) => c.startsWith('delete'))).toBe(false);
  });

  it('keeps the links while another column of the use remains, and ends them with the last', async () => {
    state.stored = [column('a'), column('b'), column('x', { rubricGroup: 'other' })];
    await deleteGradeColumn(column('a'), null, 'C');
    expect(state.calls).toEqual(['delete a']);
    state.calls = [];
    state.stored = [column('b'), column('x', { rubricGroup: 'other' })];
    await deleteGradeColumn(column('b'), null, 'C');
    expect(state.calls).toEqual(['revoke b', 'close g', 'delete b']);
  });

  it('asks for no links of an ordinary grade', async () => {
    await deleteGradeColumn(column('n', { rubric: undefined, rubricGroup: undefined }), null, 'C');
    await deleteItemPage([column('m', { rubric: undefined, rubricGroup: undefined })], 'C');
    expect(state.calls).toEqual(['delete n', 'delete m']);
  });
});
