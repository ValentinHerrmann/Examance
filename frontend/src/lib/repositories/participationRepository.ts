/** Participation notes (issue #389, docs/dev/participation.md): follow the results mode like the gradebook, the server in `all-server`, this browser (`db.participationNotes`) in `hybrid`. The only reader and writer of those rows; a note is never trashed (tombstones are writes, the only delete is a permanent erase). */
import { api } from '#lib/api/client';
import { db } from '#lib/db/db';
import { decryptParticipationNote, encryptParticipationNote } from '#lib/db/dbEncryption';
import type { ParticipationNoteRecord } from '#lib/db/schema';
import { get } from 'svelte/store';
import { enqueueOrThrow, enqueueRequest, isTransientError, offlineQueue } from '#lib/services/offlineQueue';
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import { sealedApi } from '#lib/repositories/rosterRepository';
import { sealedFields, type SealedApi } from '#lib/repositories/sealedMapping';

interface NoteApi extends SealedApi {
  id: string;
  course_id: string;
  student_id: string;
  created_at?: string;
  updated_at?: string;
}

/** The stored note changed since the caller read it: re-read it and apply the edit again, so no version is lost. */
export class NoteConflictError extends Error {
  constructor(public readonly noteId: string) {
    super('The participation note changed since it was read.');
    this.name = 'NoteConflictError';
  }
}

const mapApiToParticipationNote = (row: NoteApi): ParticipationNoteRecord => ({
  id: row.id,
  courseId: row.course_id,
  studentId: row.student_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  ...sealedFields(row),
});

const notePath = (id: string) => `/participation/notes/${id}`;

/** True while a write of this note waits in the offline queue: the server does not have its newest version yet. */
export function noteWritePending(id: string): boolean {
  const path = notePath(id);
  return get(offlineQueue).some((req) => req.url === path || req.url.startsWith(`${path}?`));
}
const noteBody = (row: ParticipationNoteRecord) => ({ ...sealedApi(row), course_id: row.courseId, student_id: row.studentId });

function notesQuery(filter: { courseId?: string; studentId?: string }): string {
  const params = new URLSearchParams();
  if (filter.courseId) params.set('course_id', filter.courseId);
  if (filter.studentId) params.set('student_id', filter.studentId);
  const query = params.toString();
  return query ? `?${query}` : '';
}

/** Raw server reads, still sealed: the repository below, the mover and the backup. */
export const participationServerReads = {
  notes: async (filter: { courseId?: string; studentId?: string } = {}) =>
    (await api.get<NoteApi[]>(`/participation/notes${notesQuery(filter)}`, { silentError: true })).map(mapApiToParticipationNote),
};

/** Stored (sealed) local notes of one course, or of every course. */
function storedParticipationNotes(courseId?: string): Promise<ParticipationNoteRecord[]> {
  return courseId ? db.participationNotes.where('courseId').equals(courseId).toArray() : db.participationNotes.toArray();
}

const isStale = (err: unknown) => (err as { status?: unknown } | null)?.status === 412;
const isNotFresh = (err: unknown) => (err as { code?: unknown } | null)?.code === 'ERR_NOTE_NOT_FRESH';

/** The note cannot be erased now (the server finds it older than the fresh window, or it is out of reach): delete it as a tombstone instead. */
export class NoteNotFreshError extends Error {
  constructor(public readonly noteId: string) {
    super('The participation note is no longer fresh.');
    this.name = 'NoteNotFreshError';
  }
}

/** Compare-and-set on the server; a transient failure queues the write without the precondition, since queued writes of one note replay in order. */
async function saveOnServer(sealed: ParticipationNoteRecord, note: ParticipationNoteRecord, expectedUpdatedAt?: string): Promise<ParticipationNoteRecord> {
  const path = notePath(sealed.id);
  const body = noteBody(sealed);
  // Behind a queued write of the same note, never ahead of it: a direct write would be overwritten by the older queued one.
  if (noteWritePending(sealed.id)) {
    enqueueRequest(path, 'PUT', body);
    return note;
  }
  try {
    const row = await api.put<NoteApi>(path, expectedUpdatedAt ? { ...body, expected_updated_at: expectedUpdatedAt } : body, { silentError: true });
    return { ...note, createdAt: row.created_at, updatedAt: row.updated_at };
  } catch (err) {
    if (isStale(err)) throw new NoteConflictError(sealed.id);
    enqueueOrThrow(err, path, 'PUT', body);
    return note;
  }
}

/** Compare-and-set in this browser, in one transaction with the write. */
async function saveLocally(sealed: ParticipationNoteRecord, note: ParticipationNoteRecord, expectedUpdatedAt?: string): Promise<ParticipationNoteRecord> {
  const updatedAt = new Date().toISOString();
  let createdAt = updatedAt;
  await db.transaction('rw', db.participationNotes, async () => {
    const stored = await db.participationNotes.get(sealed.id);
    // Like the server: a note changed or erased since it was read is a conflict.
    if (expectedUpdatedAt !== undefined && stored?.updatedAt !== expectedUpdatedAt) throw new NoteConflictError(sealed.id);
    createdAt = stored?.createdAt ?? note.createdAt ?? updatedAt;
    await db.participationNotes.put({ ...sealed, createdAt, updatedAt });
  });
  return { ...note, createdAt, updatedAt };
}

export const participationNoteRepository = {
  /** One course's notes, opened, tombstones included; a failed read throws (never an empty list). */
  async getByCourse(courseId: string, key: CryptoKey | null): Promise<ParticipationNoteRecord[]> {
    const rows = resultsAreLocal() ? await storedParticipationNotes(courseId) : await participationServerReads.notes({ courseId });
    return Promise.all(rows.map((r) => decryptParticipationNote(r, key)));
  },

  /** The stored copy of *note* (looked up by its course and student), opened; null when it is gone. */
  async get(note: Pick<ParticipationNoteRecord, 'id' | 'courseId' | 'studentId'>, key: CryptoKey | null): Promise<ParticipationNoteRecord | null> {
    const row = resultsAreLocal()
      ? await db.participationNotes.get(note.id)
      : (await participationServerReads.notes({ courseId: note.courseId, studentId: note.studentId })).find((n) => n.id === note.id);
    return row ? decryptParticipationNote(row, key) : null;
  },

  /** One student's notes across every course, opened (log, GDPR export). */
  async getByStudent(studentId: string, key: CryptoKey | null): Promise<ParticipationNoteRecord[]> {
    const rows = resultsAreLocal()
      ? await db.participationNotes.where('studentId').equals(studentId).toArray()
      : await participationServerReads.notes({ studentId });
    return Promise.all(rows.map((r) => decryptParticipationNote(r, key)));
  },

  /** Every note of the account, opened (workspace backup). */
  async getAll(key: CryptoKey | null): Promise<ParticipationNoteRecord[]> {
    const rows = resultsAreLocal() ? await storedParticipationNotes() : await participationServerReads.notes();
    return Promise.all(rows.map((r) => decryptParticipationNote(r, key)));
  },

  /** Replaces the whole sealed note and returns it as stored; with *expectedUpdatedAt* (passed back exactly as read) a note changed or erased since throws `NoteConflictError`. A note that failed to decrypt is refused by the codec. */
  async save(note: ParticipationNoteRecord, key: CryptoKey | null, opts: { expectedUpdatedAt?: string } = {}): Promise<ParticipationNoteRecord> {
    const sealed = await encryptParticipationNote(note, key);
    return resultsAreLocal() ? saveLocally(sealed, note, opts.expectedUpdatedAt) : saveOnServer(sealed, note, opts.expectedUpdatedAt);
  },

  /** Erases a fresh note for good: no trash, no tombstone. The server decides freshness by its own receipt time; past the window, or while it is out of reach, this throws `NoteNotFreshError`. */
  async erase(noteId: string): Promise<void> {
    if (resultsAreLocal()) {
      await db.participationNotes.delete(noteId);
      return;
    }
    const url = `${notePath(noteId)}?permanent=true`;
    // The note's own first write is still queued (a fresh note has no later write): erase after it, or the queued write would bring the note back; it replays fresh with it.
    if (noteWritePending(noteId)) {
      enqueueRequest(url, 'DELETE');
      return;
    }
    try {
      await api.delete(url, { silentError: true });
    } catch (err) {
      // Never queue this erase: replayed past the fresh window it is refused and dropped, and the note stays live on the server.
      if (isNotFresh(err) || isTransientError(err)) throw new NoteNotFreshError(noteId);
      enqueueOrThrow(err, url, 'DELETE');
    }
  },
};

/** Server-side writers used only by `services/resultsMover.ts` and the archive import (sealed rows as stored, nothing re-encrypted). */
export const participationServerWriters = {
  async note(row: ParticipationNoteRecord): Promise<void> {
    await api.put(notePath(row.id), noteBody(row), { silentError: true });
  },
};
