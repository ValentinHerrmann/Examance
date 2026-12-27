import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { GradeItemRecord } from '../src/lib/db/schema';

const state = vi.hoisted(() => ({ calls: [] as string[], fail: '', stored: [] as unknown[], waiting: 0 }));
const log = (name: string) => async (arg: { id?: string; courseId?: string; group?: string } | string) => {
  state.calls.push(typeof arg === 'string' ? `${name} ${arg}` : `${name} ${arg.id ?? arg.group}`);
  if (state.fail === name) throw new Error('offline');
};
vi.mock('#lib/sharing/sheetShare', () => ({ revokeSheetUse: (i: GradeItemRecord) => log('revoke')(i) }));
vi.mock('#lib/gradebook/teamSignupSync', () => ({
  closeSignup: (u: { group: string }) => log('close')(u),
  waitingTeams: async () => {
    if (state.fail === 'waiting') throw new Error('offline');
    return state.waiting;
  },
}));
vi.mock('#lib/repositories/gradebookRepository', () => ({
  gradeItemRepository: { delete: (id: string) => log('delete')(id), getByCourse: async () => state.stored },
}));

const { checkColumnDelete, checkPageDelete, deleteGradeColumn, deleteItemPage } = await import('../src/lib/gradebook/deleteGradeItems');

const column = (id: string, over: Partial<GradeItemRecord> = {}) => ({ id, courseId: 'c', rubricGroup: 'g', rubric: {}, ...over }) as GradeItemRecord;

describe('deleting a criterion sheet use', () => {
  beforeEach(() => {
    state.calls = [];
    state.fail = '';
    state.stored = [];
    state.waiting = 0;
  });

  it('ends the result links and the sign-up link before the first column goes', async () => {
    await deleteItemPage([column('a'), column('b')], 'C', 0);
    expect(state.calls).toEqual(['revoke a', 'close g', 'delete a', 'delete b']);
  });

  it.each(['waiting', 'revoke', 'close'])('deletes nothing when "%s" fails', async (step) => {
    state.fail = step;
    await expect(deleteItemPage([column('a')], 'C', 0)).rejects.toThrow('offline');
    expect(state.calls.some((c) => c.startsWith('delete'))).toBe(false);
  });

  it('keeps the links while another column of the use remains, and ends them with the last', async () => {
    state.stored = [column('a'), column('b'), column('x', { rubricGroup: 'other' })];
    await deleteGradeColumn(column('a'), null, 'C', 0);
    expect(state.calls).toEqual(['delete a']);
    state.calls = [];
    state.stored = [column('b'), column('x', { rubricGroup: 'other' })];
    await deleteGradeColumn(column('b'), null, 'C', 0);
    expect(state.calls).toEqual(['revoke b', 'close g', 'delete b']);
  });

  it('keeps the links while an item of the course cannot be opened: it may be another column', async () => {
    state.stored = [column('b'), { id: 'x', courseId: 'c', decryptFailed: 'failed' }];
    expect(await checkColumnDelete(column('b'), null)).toEqual({ endsLinks: false, waiting: 0 });
    await deleteGradeColumn(column('b'), null, 'C', 0);
    expect(state.calls).toEqual(['delete b']);
  });

  it('counts the teams that wait on the link, and stops when more came in than the teacher confirmed', async () => {
    state.waiting = 4;
    expect(await checkPageDelete([column('a')])).toEqual({ endsLinks: true, waiting: 4 });
    expect(await checkColumnDelete(column('a'), null)).toEqual({ endsLinks: true, waiting: 4 });
    await expect(deleteItemPage([column('a')], 'C', 3)).rejects.toThrow();
    await expect(deleteGradeColumn(column('a'), null, 'C', 3)).rejects.toThrow();
    expect(state.calls).toEqual([]);
    await deleteItemPage([column('a')], 'C', 4);
    expect(state.calls).toEqual(['revoke a', 'close g', 'delete a']);
  });

  it('refuses the question when the waiting teams cannot be read', async () => {
    state.fail = 'waiting';
    await expect(checkColumnDelete(column('a'), null)).rejects.toThrow('offline');
  });

  it('asks for no links of an ordinary grade', async () => {
    await deleteGradeColumn(column('n', { rubric: undefined, rubricGroup: undefined }), null, 'C', 0);
    await deleteItemPage([column('m', { rubric: undefined, rubricGroup: undefined })], 'C', 0);
    expect(state.calls).toEqual(['delete n', 'delete m']);
  });
});
