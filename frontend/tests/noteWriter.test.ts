import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { get } from 'svelte/store';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { api } from '../src/lib/api/client';
import { db } from '../src/lib/db/db';
import type { ParticipationNoteRecord } from '../src/lib/db/schema';
import { NoteWriter } from '../src/lib/participation/noteWriter.svelte';
import { clearOfflineQueue, offlineQueue } from '../src/lib/services/offlineQueue';
import { rowsMissingLocally } from '../src/lib/services/resultsMover';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';

vi.mock('../src/lib/api/client', () => ({ api: { get: vi.fn(), put: vi.fn(), delete: vi.fn() } }));

const offline = () => Object.assign(new Error('offline'), { code: 'ERR_NETWORK' });
const queued = () => get(offlineQueue).map((r) => `${r.method} ${r.url}`);

let key: CryptoKey;

async function writer(): Promise<NoteWriter> {
  key ??= await crypto.subtle.importKey('raw', new Uint8Array(32).fill(7), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return new NoteWriter(() => key);
}

describe('NoteWriter with queued writes (all-server)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    clearOfflineQueue();
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
  });

  it('undoes a note whose write is still queued by queuing the erase behind it, never asking the server', async () => {
    const w = await writer();
    vi.mocked(api.put).mockRejectedValueOnce(offline());
    const undo = await w.log('course-1', 'student-1', { symbol: '+' }, '2026-12-06');
    expect(typeof undo).toBe('function');
    const id = w.notes[0].id;
    expect(queued()).toEqual([`PUT /participation/notes/${id}`]);

    // Back online: the old code re-read the note from the server, found nothing and dropped it, while the queued PUT later brought it back.
    await (undo as () => Promise<void>)();
    expect(api.get).not.toHaveBeenCalled();
    expect(api.delete).not.toHaveBeenCalled();
    expect(queued()).toEqual([`PUT /participation/notes/${id}`, `DELETE /participation/notes/${id}?permanent=true`]);
    expect(w.notes).toEqual([]);
  });

  it('queues an edit behind the note’s queued write instead of sending it ahead', async () => {
    const w = await writer();
    vi.mocked(api.put).mockRejectedValueOnce(offline());
    await w.log('course-1', 'student-1', { symbol: '+' }, '2026-12-06');
    await w.edit(w.notes[0], { symbol: '-' });
    expect(api.put).toHaveBeenCalledTimes(1);
    expect(queued()).toHaveLength(2);
    expect(w.notes[0].symbol).toBe('-');
  });

  it('deletes an older note offline as a queued tombstone instead of failing on the re-read', async () => {
    const w = await writer();
    const note: ParticipationNoteRecord = { id: 'note-1', courseId: 'course-1', studentId: 'student-1', date: '2026-11-02', symbol: '+', recordedAt: '2026-11-02T08:00:00.000Z', updatedAt: '2026-11-02T08:00:00.000Z' };
    w.reset('course-1', [note]);
    vi.mocked(api.get).mockRejectedValue(offline());
    vi.mocked(api.put).mockRejectedValue(offline());
    const outcome = await w.remove(note);
    expect(typeof outcome).toBe('function');
    expect(w.status.state).toBe('saved');
    expect(queued()).toEqual(['PUT /participation/notes/note-1']);
    expect(w.notes[0].deletedAt).toBeTruthy();
  });

  it('tombstones a fresh stored note when the erase fails transiently, never queuing an erase that could replay past the fresh window', async () => {
    const w = await writer();
    const note: ParticipationNoteRecord = { id: 'note-3', courseId: 'course-1', studentId: 'student-1', date: '2026-12-06', symbol: '+', recordedAt: new Date().toISOString(), updatedAt: '2026-12-06T08:00:00.000Z' };
    w.reset('course-1', [note]);
    vi.mocked(api.get).mockRejectedValue(offline());
    vi.mocked(api.delete).mockRejectedValue(offline());
    vi.mocked(api.put).mockRejectedValue(offline());
    const outcome = await w.remove(note);
    expect(typeof outcome).toBe('function');
    expect(api.delete).toHaveBeenCalledTimes(1);
    expect(queued()).toEqual(['PUT /participation/notes/note-3']);
    expect(w.notes[0].deletedAt).toBeTruthy();
  });

  it('re-reads only the note’s own course and student, not every course of the student', async () => {
    const w = await writer();
    const note: ParticipationNoteRecord = { id: 'note-2', courseId: 'course-1', studentId: 'student-1', date: '2026-11-02', symbol: '+', recordedAt: '2026-11-02T08:00:00.000Z', updatedAt: '2026-11-02T08:00:00.000Z' };
    w.reset('course-1', [note]);
    vi.mocked(api.get).mockResolvedValue([]);
    expect(await w.remove(note)).toBe('gone');
    expect(vi.mocked(api.get).mock.calls[0][0]).toBe('/participation/notes?course_id=course-1&student_id=student-1');
  });
});

describe('moving notes into this browser', () => {
  it('finds a moved note missing even when older notes keep the count up', async () => {
    await db.participationNotes.clear();
    await db.participationNotes.bulkPut([{ id: 'old-1', courseId: 'c', studentId: 's' }, { id: 'old-2', courseId: 'c', studentId: 's' }]);
    expect(await rowsMissingLocally(db.participationNotes, ['moved-1'])).toBe(true);
    expect(await rowsMissingLocally(db.participationNotes, ['old-1', 'old-2'])).toBe(false);
  });
});
