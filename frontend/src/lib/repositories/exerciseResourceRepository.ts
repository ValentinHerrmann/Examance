/** Exercise resource files: local staging area plus server sync. The editor works against a *staging* owner id, never the live exercise, so files can be attached and previewed before it exists; Save flushes the staged set to the API, cancel discards it. Dexie is the working copy; server-seeded rows carry only metadata until their bytes are needed. */

import { compareCodeUnits } from '#lib/utils/compare';
import { api } from '#lib/api/client';
import { newTrashGroup, trashHeaders } from '#lib/trash/group';
import { uint8ArrayToBase64 } from '#lib/crypto/aesGcm';
import { db } from '#lib/db/db';
import { decryptResourceBytes, encryptResource } from '#lib/db/dbEncryption';
import type { ExerciseResourceRecord } from '#lib/db/schema';
import type { LatexResourceFile } from '#lib/latex/resources';
import { compareText } from '#lib/utils/listSort';
import { errorStatus } from '#lib/utils/errorText';
import type { ApiSchemas } from '#lib/api/schemas';

type ResourceApi = ApiSchemas['ExerciseResourceResponse'];

/** Resource requests never raise the global error toast: the panel reports them in place. */
const QUIET = { silentError: true };

function mapApiToRecord(raw: ResourceApi, ownerId: string): ExerciseResourceRecord {
  return {
    id: raw.id,
    exerciseId: ownerId,
    filename: raw.filename,
    mimeType: raw.mime_type ?? 'application/octet-stream',
    byteSize: raw.byte_size ?? 0,
    createdAt: raw.created_at,
    remoteId: raw.id,
    remoteExerciseId: raw.exercise_id,
    pendingUpload: false
  };
}

async function listOnServer(exerciseId: string, ownerId = exerciseId): Promise<ExerciseResourceRecord[]> {
  const raw = await api.get<ResourceApi[]>(`/exercises/${exerciseId}/resources`, QUIET);
  return raw.map((r) => mapApiToRecord(r, ownerId));
}

function sortByName(rows: ExerciseResourceRecord[]): ExerciseResourceRecord[] {
  return rows.sort((a, b) => compareText(a.filename, b.filename));
}

export const exerciseResourceRepository = {
  /** Everything currently attached to *ownerId* in the local database. */
  async listLocal(ownerId: string): Promise<ExerciseResourceRecord[]> {
    const rows = await db.exerciseResources.where('exerciseId').equals(ownerId).toArray();
    return sortByName(rows);
  },

    /** Fill a staging area with what *exerciseId* has. Local mode copies bytes; against a server only metadata, so opening the editor doesn't download every figure. Silent if the exercise isn't on the server yet. */
  async seedStaging(exerciseId: string, stagingId: string, key: CryptoKey | null): Promise<void> {
    await db.exerciseResources.where('exerciseId').equals(stagingId).delete();

    const local = await this.listLocal(exerciseId);
    for (const row of local) {
      const bytes = await this.getBytes(row, key).catch(() => null); // NOSONAR: one file at a time keeps decrypted bytes bounded
      const copy: ExerciseResourceRecord = {
        ...row,
        id: crypto.randomUUID(),
        exerciseId: stagingId,
        pendingUpload: bytes !== null && !row.remoteId
      };
      await db.exerciseResources.put( // NOSONAR: IndexedDB writes run in order
        bytes ? await encryptResource(copy, bytes, key) : { ...copy, dataCt: undefined, dataIv: undefined, data: undefined } // NOSONAR: one file at a time keeps decrypted bytes bounded
      );
    }

    if (local.length > 0) return;

    try {
      for (const row of await listOnServer(exerciseId, stagingId)) {
        await db.exerciseResources.put({ ...row, id: crypto.randomUUID() }); // NOSONAR: IndexedDB writes run in order
      }
    } catch {
      // Unsaved exercise, offline, or a server that does not know it — the staging area simply starts empty.
    }
  },

  /** File names attached to *exerciseId*: the local rows, else the server's metadata; [] when neither is reachable. */
  async listNames(exerciseId: string): Promise<string[]> {
    let rows = await this.listLocal(exerciseId);
    if (rows.length === 0) rows = await listOnServer(exerciseId).catch(() => []);
    return rows.map((r) => r.filename);
  },

  /** Raw bytes: the local copy if there is one, otherwise a download. */
  async getBytes(resource: ExerciseResourceRecord, key: CryptoKey | null): Promise<Uint8Array> {
    if (resource.dataCt || resource.data) {
      return decryptResourceBytes(resource, key);
    }
    if (!resource.remoteId || !resource.remoteExerciseId) {
      throw new Error(`No stored bytes for "${resource.filename}".`);
    }
    const buf = await api.getBinary(
      `/exercises/${resource.remoteExerciseId}/resources/${resource.remoteId}`,
      QUIET
    );
    return new Uint8Array(buf);
  },

    /** Add or replace a file in a staging area (nothing uploaded; see `commit`). Re-using a filename replaces it, as with a corrected figure. */
  async stage(
    ownerId: string,
    filename: string,
    mimeType: string,
    bytes: Uint8Array,
    key: CryptoKey | null
  ): Promise<ExerciseResourceRecord> {
    const existing = (await this.listLocal(ownerId)).find((r) => r.filename === filename);

    const meta: ExerciseResourceRecord = {
      id: existing?.id ?? crypto.randomUUID(),
      exerciseId: ownerId,
      filename,
      mimeType,
      byteSize: bytes.length,
      createdAt: existing?.createdAt ?? new Date().toISOString(),
      remoteId: existing?.remoteId,
      remoteExerciseId: existing?.remoteExerciseId,
      pendingUpload: true
    };

    const record = await encryptResource(meta, bytes, key);
    await db.exerciseResources.put(record);
    return record;
  },

  async rename(resource: ExerciseResourceRecord, filename: string): Promise<ExerciseResourceRecord> {
    const updated = { ...resource, filename };
    await db.exerciseResources.put(updated);
    return updated;
  },

  async remove(resource: ExerciseResourceRecord): Promise<void> {
    await db.exerciseResources.delete(resource.id);
  },

  async deleteForExercise(ownerId: string): Promise<void> {
    await db.exerciseResources.where('exerciseId').equals(ownerId).delete();
  },

    /** Make the staged set the exercise's set. Local rows are re-keyed onto *exerciseId*; against a server the staged set is authoritative: new files upload and files removed while editing are deleted there, only once every upload succeeded. Called only after the exercise itself was saved, so the id exists. `keepStaging` (an autosaving editor, issue #232) leaves the staging area in place, so later edits can be committed again. */
  async commit(
    stagingId: string,
    exerciseId: string,
    key: CryptoKey | null,
    { keepStaging = false }: { keepStaging?: boolean } = {}
  ): Promise<{ errors: string[]; status?: number; listFailed?: boolean }> {
    const errors: string[] = [];
    // HTTP status of the first failed request (none for a network failure), for the caller's error dialog.
    let status: number | undefined;
    const fail = (err: unknown, text: string) => {
      errors.push(text);
      const failed = errorStatus(err);
      if (status === undefined && failed !== undefined && failed > 0) status = failed;
    };
    const staged = await this.listLocal(stagingId);
    let remote: ExerciseResourceRecord[] = [];
    // A failed list is not an upload failure: every staged file is then sent again.
    let listFailed = false;
    try {
      remote = await listOnServer(exerciseId);
    } catch (err: unknown) {
      listFailed = true;
      console.warn('Could not read the exercise files from the server:', (err as { message?: string } | null)?.message ?? err);
    }

    for (const row of staged) {
      const unchanged =
        !row.pendingUpload &&
        row.remoteExerciseId === exerciseId &&
        remote.some((r) => r.filename === row.filename && r.byteSize === row.byteSize);
      if (unchanged) continue;

      try {
        const bytes = await this.getBytes(row, key); // NOSONAR: one file at a time keeps decrypted bytes bounded
        const created = await api.post<ResourceApi>( // NOSONAR: uploads run one at a time, in order
          `/exercises/${exerciseId}/resources`,
          {
            filename: row.filename,
            mime_type: row.mimeType,
            content_b64: uint8ArrayToBase64(bytes)
          },
          QUIET
        );
        row.remoteId = created.id;
        row.remoteExerciseId = exerciseId;
        row.pendingUpload = false;
      } catch (err: unknown) {
        fail(err, `${row.filename}: ${(err as { message?: string } | null)?.message || 'upload failed'}`);
      }
    }

    // Deletes run only after every upload succeeded: a renamed server-only row reads its bytes from the old file (#454).
    if (errors.length === 0) {
      const stagedNames = new Set(staged.map((r) => r.filename));
      // Files removed while editing go to the trash as one action (issue #125).
      const headers = trashHeaders({ group: newTrashGroup() });
      const stale = remote.filter((row) => !stagedNames.has(row.filename) && row.remoteId);
      await Promise.all(
        stale.map((row) =>
          // A failure means already gone, or gone by someone else's hand: nothing to undo.
          api.delete(`/exercises/${exerciseId}/resources/${row.remoteId}`, { ...QUIET, headers }).catch(() => undefined)
        )
      );
    }

    if (keepStaging) {
      await this.mirrorStaging(staged, exerciseId, key);
      return { errors, status, listFailed };
    }

    // Replace whatever the exercise had locally with the staged set.
    await db.exerciseResources.where('exerciseId').equals(exerciseId).delete();
    for (const row of staged) {
      await db.exerciseResources.put({ ...row, exerciseId }); // NOSONAR: IndexedDB writes run in order
    }
    await db.exerciseResources.where('exerciseId').equals(stagingId).delete();

    return { errors, status, listFailed };
  },

  /** Keeps the staged rows (with their upload state) and gives the exercise its own copies. A copy needs a new id and so a new seal (AAD is the id); an unchanged copy is kept as is. */
  async mirrorStaging(staged: ExerciseResourceRecord[], exerciseId: string, key: CryptoKey | null): Promise<void> {
    const current = await this.listLocal(exerciseId);
    const kept = new Set<string>();
    for (const row of staged) {
      await db.exerciseResources.put(row); // NOSONAR: IndexedDB writes run in order
      const twin = current.find(
        (c) => !kept.has(c.id) && c.filename === row.filename && c.byteSize === row.byteSize && !!row.remoteId && c.remoteId === row.remoteId
      );
      if (twin) {
        kept.add(twin.id);
        continue;
      }
      const bytes = await this.getBytes(row, key).catch(() => null); // NOSONAR: one file at a time keeps decrypted bytes bounded
      const copy: ExerciseResourceRecord = { ...row, id: crypto.randomUUID(), exerciseId };
      kept.add(copy.id);
      await db.exerciseResources.put( // NOSONAR: IndexedDB writes run in order
        bytes ? await encryptResource(copy, bytes, key) : { ...copy, dataCt: undefined, dataIv: undefined, data: undefined } // NOSONAR: one file at a time keeps decrypted bytes bounded
      );
    }
    const drop = current.filter((c) => !kept.has(c.id)).map((c) => c.id);
    if (drop.length > 0) await db.exerciseResources.bulkDelete(drop);
  },

  /** The local file set of *ownerId* as one string: changes on add, remove, rename and replace (a replaced file is pending upload again). */
  async stagedSignature(ownerId: string): Promise<string> {
    const rows = await this.listLocal(ownerId);
    return rows.map((r) => `${r.id}:${r.filename}:${r.byteSize}:${r.pendingUpload ? 1 : 0}`).sort(compareCodeUnits).join('|');
  },

  /** The files to export for a saved exercise, from the server's list: a local cache can miss files added in another browser. A failed read throws. */
  async listForExport(exerciseId: string): Promise<ExerciseResourceRecord[]> {
    return sortByName(await listOnServer(exerciseId));
  },

  /** Resource files for a compilation. `inline` = bytes the server can't look up (staged files); `exerciseIds` = saved exercises whose files the server loads itself (smaller request). `needBytes` forces everything inline: the WASM engine runs in the browser with no database. */
  async collectForCompile(
    owners: { id: string; label?: string; staged?: boolean }[],
    key: CryptoKey | null,
    needBytes: boolean
  ): Promise<{ inline: LatexResourceFile[]; exerciseIds: string[]; unreadable: string[] }> {
    const inline: LatexResourceFile[] = [];
    const exerciseIds: string[] = [];
    const unreadable: string[] = [];

    for (const owner of owners) {
      const serverResolvable = !owner.staged;
      if (serverResolvable && !needBytes) {
        exerciseIds.push(owner.id);
        continue;
      }

      let rows = await this.listLocal(owner.id); // NOSONAR: owners are read in order; blobs are decrypted one at a time
      if (rows.length === 0 && serverResolvable) {
        rows = await listOnServer(owner.id).catch(() => []); // NOSONAR: owners are read in order; blobs are decrypted one at a time
      }
      for (const row of rows) {
        try {
          inline.push({
            filename: row.filename,
            content: await this.getBytes(row, key), // NOSONAR: one file at a time keeps decrypted bytes bounded
            owner: owner.label ?? owner.id
          });
        } catch {
          // Unreadable file (locked vault, deleted on the server): the compile still runs and the missing-graphics check reports the gap.
          unreadable.push(row.filename);
        }
      }
    }

    return { inline, exerciseIds, unreadable };
  }
};
