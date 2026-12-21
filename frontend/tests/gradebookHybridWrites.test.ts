import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { db } from '../src/lib/db/db';
import type { GradeEntryRecord, GradeItemRecord } from '../src/lib/db/schema';
import { MarkWriter } from '../src/lib/gradebook/markWriter.svelte';
import { gradeEntryRepository, gradeItemRepository, newestPerStudent } from '../src/lib/repositories/gradebookRepository';
import { saveSheetPlan } from '../src/lib/gradebook/gradebookData';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';

vi.mock('../src/lib/api/client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/api/client')>()),
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), delete: vi.fn() },
}));

let key: CryptoKey;
const item: GradeItemRecord = { id: 'item-1', courseId: 'c1', type: 'presentation', title: 'Talk', teams: [{ id: 't', name: 'A', memberIds: ['a', 'gone'] }] };

async function writer(): Promise<MarkWriter> {
  key ??= await crypto.subtle.importKey('raw', new Uint8Array(32).fill(5), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return new MarkWriter(() => key, () => {});
}

const stored = async () => gradeEntryRepository.getByCourse('c1', key);

describe('gradebook writes in hybrid mode', () => {
  beforeEach(async () => {
    await Promise.all([db.gradeItems.clear(), db.gradeEntries.clear(), db.trash.clear()]);
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
  });

  it('refuses a second grade for the same item and student, like the server (A10)', async () => {
    // Regression: hybrid stored duplicates, which the move to the server then could not send.
    await writer();
    await gradeEntryRepository.save({ id: 'e1', itemId: 'item-1', studentId: 'a', value: 2 }, key);
    await expect(gradeEntryRepository.save({ id: 'e2', itemId: 'item-1', studentId: 'a', value: 3 }, key)).rejects.toMatchObject({ code: 'ERR_GRADE_ENTRY_EXISTS' });
    expect(await db.gradeEntries.count()).toBe(1);
  });

  it('writes a stale view’s mark onto the stored grade instead of a duplicate (A10)', async () => {
    const first = await writer();
    const stale = await writer();
    first.reset([], new Set());
    stale.reset([], new Set());
    await first.mark(item, 'a', { value: 2 });
    await stale.mark(item, 'a', { value: 4 });
    const entries = await stored();
    expect(entries.map((e) => [e.studentId, e.value])).toEqual([['a', 4]]);
  });

  it('never gives the team grade to members who left or were deleted (B2)', async () => {
    const w = await writer();
    w.reset([], new Set());
    await w.markTeam(item, 't', { value: 2 }, ['a']);
    expect((await stored()).map((e) => e.studentId)).toEqual(['a']);
  });

  it('retries a team grade that failed halfway without refusing the copies already stored (#467)', async () => {
    // Regression: copies were remembered only after the loop, so a retry recreated them and hit ERR_GRADE_ENTRY_EXISTS.
    const team: GradeItemRecord = { ...item, teams: [{ id: 't', name: 'A', memberIds: ['a', 'b'] }] };
    const w = await writer();
    w.reset([], new Set());
    const real = gradeEntryRepository.save.bind(gradeEntryRepository);
    const save = vi.spyOn(gradeEntryRepository, 'save').mockImplementationOnce(real).mockRejectedValueOnce(new Error('offline'));
    expect(await w.markTeam(team, 't', { value: 2 }, ['a', 'b'])).toBeNull();
    save.mockRestore();
    expect(await w.markTeam(team, 't', { value: 2 }, ['a', 'b'])).not.toBeNull();
    expect((await stored()).map((e) => [e.studentId, e.value, e.fromTeam]).sort((x, y) => String(x[0]).localeCompare(String(y[0])))).toEqual([
      ['a', 2, 't'],
      ['b', 2, 't'],
    ]);
  });

  it('counts a note on an open AI suggestion as a teacher edit: still open, but no longer the agent\'s (#467)', async () => {
    const open: GradeEntryRecord = { id: 'e1', itemId: 'item-1', studentId: 'a', value: 2, agent: { note: 'klar', at: '2026-12-01T10:00:00.000Z' } };
    const w = await writer();
    await gradeEntryRepository.save(open, key);
    w.reset(await stored(), new Set());
    await w.saveNote(item, 'a', 'nachgefragt');
    const [entry] = await stored();
    expect(entry.note).toBe('nachgefragt');
    expect(entry.agent?.confirmedAt).toBeUndefined();
    expect(entry.agent?.editedAt).toBeTruthy();
  });

  it('removes the team copies on "✕" instead of storing empty grades (A17)', async () => {
    const w = await writer();
    w.reset([], new Set());
    await w.markTeam(item, 't', { value: 2 }, ['a', 'gone']);
    const undo = await w.markTeam(item, 't', {}, ['a', 'gone']);
    expect(await stored()).toEqual([]);
    await undo?.();
    expect((await stored()).map((e) => [e.studentId, e.value, e.fromTeam]).sort((a, b) => String(a[0]).localeCompare(String(b[0])))).toEqual([
      ['a', 2, 't'],
      ['gone', 2, 't'],
    ]);
  });

  it('writes a plan onto the item as stored now, not the copy the page read (#465)', async () => {
    await writer();
    const column: GradeItemRecord = { ...item, teams: undefined, rubric: { sheetId: 's', sheetName: 'S', content: { mode: 'grades', sections: [] } as never, gradeId: 'g' } };
    await gradeItemRepository.save(column, key);
    // Another tab renamed the column after this page read it.
    await gradeItemRepository.save({ ...column, title: 'Renamed' }, key);
    await saveSheetPlan([column], { teams: [{ id: 't', name: 'A', memberIds: ['a'] }], schedule: [] }, key);
    const [saved] = await gradeItemRepository.getByCourse('c1', key);
    expect(saved).toMatchObject({ title: 'Renamed', teams: [{ id: 't', name: 'A', memberIds: ['a'] }] });
  });
});

describe('newestPerStudent', () => {
  it('keeps the newest grade of each pair for the move to the server (A10)', () => {
    const rows: GradeEntryRecord[] = [
      { id: 'old', itemId: 'i', studentId: 's', updatedAt: '2026-01-01T00:00:00Z' },
      { id: 'new', itemId: 'i', studentId: 's', updatedAt: '2026-02-01T00:00:00Z' },
      { id: 'other', itemId: 'i', studentId: 't' },
    ];
    const { kept, dropped } = newestPerStudent(rows);
    expect(kept.map((e) => e.id)).toEqual(['new', 'other']);
    expect(dropped.map((e) => e.id)).toEqual(['old']);
  });
});
