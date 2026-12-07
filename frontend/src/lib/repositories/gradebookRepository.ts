/** Gradebook (issue #375, docs/dev/gradebook.md): grade items and grades follow the results mode like the roster: the server in `all-server`, this browser (`db.gradeItems`, `db.gradeEntries`) in `hybrid`. The only reader and writer of those rows. */
import { api, ApiError } from '#lib/api/client';
import { db } from '#lib/db/db';
import { decryptGradeEntry, decryptGradeItem, encryptGradeEntry, encryptGradeItem } from '#lib/db/dbEncryption';
import type { GradeEntryRecord, GradeItemRecord } from '#lib/db/schema';
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import { deleteUrl, trashHeaders, type DeleteOptions } from '#lib/trash/group';
import { captureLocal } from '#lib/trash/localTrash';
import { withoutTeamMember } from '#lib/gradebook/teams';
import { resultWriteRefused, serverDelete, serverWrite } from '#lib/repositories/serverWrite';
import { sealedApi, sealedFields, type SealedApi } from '#lib/repositories/rosterRepository';

interface ItemApi extends SealedApi {
  id: string;
  course_id: string;
  updated_at?: string;
}

interface EntryApi extends SealedApi {
  id: string;
  item_id: string;
  student_id: string;
  updated_at?: string;
}

export const mapApiToGradeItem = (row: ItemApi): GradeItemRecord => ({ id: row.id, courseId: row.course_id, updatedAt: row.updated_at, ...sealedFields(row) });

export const mapApiToGradeEntry = (row: EntryApi): GradeEntryRecord => ({
  id: row.id,
  itemId: row.item_id,
  studentId: row.student_id,
  updatedAt: row.updated_at,
  ...sealedFields(row),
});

const itemPath = (id: string) => `/gradebook/items/${id}`;
const entryPath = (id: string) => `/gradebook/entries/${id}`;
const itemBody = (row: GradeItemRecord) => ({ ...sealedApi(row), course_id: row.courseId });
const entryBody = (row: GradeEntryRecord) => ({ ...sealedApi(row), item_id: row.itemId, student_id: row.studentId });
const courseQuery = (courseId?: string) => (courseId ? `?course_id=${encodeURIComponent(courseId)}` : '');
const pairOf = (e: Pick<GradeEntryRecord, 'itemId' | 'studentId'>) => `${e.itemId}|${e.studentId}`;

/** One grade per (item, student) like the server's unique key: the newest `updatedAt` wins (the later row on a tie); `dropped` are the others. */
export function newestPerStudent<T extends Pick<GradeEntryRecord, 'itemId' | 'studentId' | 'updatedAt'>>(entries: readonly T[]): { kept: T[]; dropped: T[] } {
  const best = new Map<string, T>();
  for (const e of entries) {
    const held = best.get(pairOf(e));
    if (!held || (e.updatedAt ?? '') >= (held.updatedAt ?? '')) best.set(pairOf(e), e);
  }
  const kept = new Set(best.values());
  return { kept: entries.filter((e) => kept.has(e)), dropped: entries.filter((e) => !kept.has(e)) };
}

/** Raw server reads, still sealed: the repositories below, the mover and the backup. */
export const gradebookServerReads = {
  items: async (courseId?: string) => (await api.get<ItemApi[]>(`/gradebook/items${courseQuery(courseId)}`, { silentError: true })).map(mapApiToGradeItem),
  entries: async (courseId?: string) => (await api.get<EntryApi[]>(`/gradebook/entries${courseQuery(courseId)}`, { silentError: true })).map(mapApiToGradeEntry),
};

/** Stored (sealed) local rows of one course's gradebook, or of every course. */
export async function storedGradebookRows(courseId?: string): Promise<{ gradeItems: GradeItemRecord[]; gradeEntries: GradeEntryRecord[] }> {
  const gradeItems = courseId ? await db.gradeItems.where('courseId').equals(courseId).toArray() : await db.gradeItems.toArray();
  if (!courseId) return { gradeItems, gradeEntries: await db.gradeEntries.toArray() };
  const ids = gradeItems.map((i) => i.id);
  return { gradeItems, gradeEntries: ids.length ? await db.gradeEntries.where('itemId').anyOf(ids).toArray() : [] };
}

/** Drops local gradebook rows (already captured into the trash). */
async function dropLocalGradebook(rows: { gradeItems: GradeItemRecord[]; gradeEntries: GradeEntryRecord[] }): Promise<void> {
  await db.transaction('rw', db.gradeItems, db.gradeEntries, async () => {
    await db.gradeEntries.bulkDelete(rows.gradeEntries.map((e) => e.id));
    await db.gradeItems.bulkDelete(rows.gradeItems.map((i) => i.id));
  });
}

export const gradeItemRepository = {
  /** One course's items, opened; a failed read throws (never an empty list). */
  async getByCourse(courseId: string, key: CryptoKey | null): Promise<GradeItemRecord[]> {
    const rows = resultsAreLocal() ? await db.gradeItems.where('courseId').equals(courseId).toArray() : await gradebookServerReads.items(courseId);
    return Promise.all(rows.map((r) => decryptGradeItem(r, key)));
  },

  /** Every item of the account, opened (workspace backup, GDPR export). */
  async getAll(key: CryptoKey | null): Promise<GradeItemRecord[]> {
    const rows = resultsAreLocal() ? await db.gradeItems.toArray() : await gradebookServerReads.items();
    return Promise.all(rows.map((r) => decryptGradeItem(r, key)));
  },

  /** Replaces the whole sealed record: callers merge onto the stored item first. */
  async save(item: GradeItemRecord, key: CryptoKey | null): Promise<void> {
    const sealed = await encryptGradeItem({ ...item, updatedAt: new Date().toISOString() }, key);
    if (resultsAreLocal()) await db.gradeItems.put(sealed);
    // A grade and the item's settings may both write a new item first; the loser's 409 is sent again as an update.
    else await serverWrite('PUT', itemPath(item.id), itemBody(sealed), { retryCode: 'ERR_GRADE_ITEM_EXISTS' });
  },

  /** Deletes an item with every grade on it (trash unless permanent); *courseTitle* labels the browser's trash entry. */
  async delete(itemId: string, opts: DeleteOptions = {}, courseTitle?: string): Promise<void> {
    if (resultsAreLocal()) {
      const items = await db.gradeItems.where('id').equals(itemId).toArray();
      const entries = await db.gradeEntries.where('itemId').equals(itemId).toArray();
      await captureLocal(opts, { kind: 'grade_item', courseTitle, rows: { gradeItems: items, gradeEntries: entries } });
      await dropLocalGradebook({ gradeItems: items, gradeEntries: entries });
      return;
    }
    await serverDelete(itemPath(itemId), opts);
  },
};

export const gradeEntryRepository = {
  /** The grades on one course's items, opened. */
  async getByCourse(courseId: string, key: CryptoKey | null): Promise<GradeEntryRecord[]> {
    const rows = resultsAreLocal() ? (await storedGradebookRows(courseId)).gradeEntries : await gradebookServerReads.entries(courseId);
    return Promise.all(rows.map((r) => decryptGradeEntry(r, key)));
  },

  /** Every grade of the account, opened (workspace backup). */
  async getAll(key: CryptoKey | null): Promise<GradeEntryRecord[]> {
    const rows = resultsAreLocal() ? await db.gradeEntries.toArray() : await gradebookServerReads.entries();
    return Promise.all(rows.map((r) => decryptGradeEntry(r, key)));
  },

  /** One student's grades across every course, opened (GDPR export). */
  async getByStudent(studentId: string, key: CryptoKey | null): Promise<GradeEntryRecord[]> {
    const rows = resultsAreLocal()
      ? await db.gradeEntries.where('studentId').equals(studentId).toArray()
      : (await gradebookServerReads.entries()).filter((e) => e.studentId === studentId);
    return Promise.all(rows.map((r) => decryptGradeEntry(r, key)));
  },

  async save(entry: GradeEntryRecord, key: CryptoKey | null): Promise<void> {
    const sealed = await encryptGradeEntry({ ...entry, updatedAt: new Date().toISOString() }, key);
    if (resultsAreLocal()) {
      // The server's unique (item, student) key, kept here too: a second grade for the pair breaks the move to the server.
      await db.transaction('rw', db.gradeEntries, async () => {
        const twin = await db.gradeEntries.where('itemId').equals(entry.itemId).filter((e) => e.studentId === entry.studentId && e.id !== entry.id).first();
        if (twin) throw new ApiError(409, 'ERR_GRADE_ENTRY_EXISTS', 'The student already has a grade on this item.');
        await db.gradeEntries.put(sealed);
      });
    }
    // A stale view's second grade for the pair: `saveMark` moves onto the stored grade instead.
    else await serverWrite('PUT', entryPath(entry.id), entryBody(sealed), { quietCodes: ['ERR_GRADE_ENTRY_EXISTS'] });
  },

  async delete(entryId: string, opts: DeleteOptions = {}, courseTitle?: string): Promise<void> {
    if (resultsAreLocal()) {
      const rows = await db.gradeEntries.where('id').equals(entryId).toArray();
      await captureLocal(opts, { kind: 'grade_entry', courseTitle, rows: { gradeEntries: rows } });
      await db.gradeEntries.delete(entryId);
      return;
    }
    await serverDelete(entryPath(entryId), opts);
  },
};

/** Server-side writers used only by `services/resultsMover.ts` and the archive import (sealed rows as stored, nothing re-encrypted). */
export const gradebookServerWriters = {
  async item(row: GradeItemRecord): Promise<void> {
    await api.put(itemPath(row.id), itemBody(row), { silentError: true });
  },
  async entry(row: GradeEntryRecord): Promise<void> {
    await api.put(entryPath(row.id), entryBody(row), { silentError: true });
  },
  /** A server grade that the moved one replaces (same item and student, another id), into the trash of *group*. */
  async replacedEntry(id: string, group: string): Promise<void> {
    await api.delete(entryPath(id), { silentError: true, headers: trashHeaders({ group }) });
  },
};

/** GDPR erasure: drops a student from the teams of every grade item in this browser and on the server, whichever the mode, since an old copy can outlive a move. */
export async function eraseTeamMember(studentId: string, key: CryptoKey): Promise<void> {
  for (const row of await db.gradeItems.toArray()) {
    const next = withoutTeamMember(await decryptGradeItem(row, key), studentId); // NOSONAR: one item at a time
    if (next) await db.gradeItems.put(await encryptGradeItem(next, key)); // NOSONAR: as above
  }
  for (const row of await gradebookServerReads.items()) {
    const next = withoutTeamMember(await decryptGradeItem(row, key), studentId); // NOSONAR: as above
    if (next) await eraseFromServerItem(next, key); // NOSONAR: as above
  }
}

/** Rewrites a server item without the student; an account that may not write results there (a hybrid old copy) loses the item instead, since deletes are never gated. */
async function eraseFromServerItem(next: GradeItemRecord, key: CryptoKey): Promise<void> {
  try {
    await gradebookServerWriters.item(await encryptGradeItem(next, key));
  } catch (err) {
    if (!resultWriteRefused(err)) throw err;
    await api.delete(deleteUrl(itemPath(next.id), { permanent: true }), { silentError: true });
  }
}
