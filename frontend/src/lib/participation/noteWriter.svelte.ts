/** The one write path for participation notes (issue #389, docs/dev/participation.md): page-owned, writes run one after another on a `WriteQueue`, every write hands back an undo, and a stale write (412) is re-read and applied once more onto the stored copy so no version is lost. */
import type { ParticipationNoteRecord } from '#lib/db/schema';
import type { Undo } from '#lib/gradebook/markWriter.svelte';
import { NoteConflictError, NoteNotFreshError, noteWritePending, participationNoteRepository } from '#lib/repositories/participationRepository';
import { isTransientError } from '#lib/services/offlineQueue';
import type { AutosaveStatus } from '#lib/utils/autosave';
import { WriteQueue } from '#lib/utils/writeQueue.svelte';
import { editNote, isFresh, restoreNote, tombstone, type NoteFields } from './notes';

export type { Undo } from '#lib/gradebook/markWriter.svelte';

/** A write's outcome: its undo; `'gone'` when the note was erased elsewhere meanwhile (it leaves the list, worth a notice); null when the write failed (the error is in `status`). */
export type NoteOutcome = Undo | 'gone' | null;

type Change = (note: ParticipationNoteRecord) => ParticipationNoteRecord;

/** A removed note: erased for good (as it was stored), or its tombstone. */
type Removed = { erased: boolean; note: ParticipationNoteRecord };

const nowIso = () => new Date().toISOString();

/** The typed fields of *note*, to edit back to them. */
const fieldsOf = (note: ParticipationNoteRecord): NoteFields => ({ date: note.date, symbol: note.symbol, value: note.value, tendency: note.tendency, comment: note.comment });

export class NoteWriter {
  /** The loaded course's notes as stored, tombstones and unreadable notes included. */
  notes = $state.raw<ParticipationNoteRecord[]>([]);
  readonly #writes = new WriteQueue();
  readonly #key: () => CryptoKey | null;
  #courseId: string | null = null;
  #loadSeq = 0;

  constructor(key: () => CryptoKey | null) {
    this.#key = key;
  }

  /** The save status of the queue (`ui/SaveStatus`). */
  get status(): AutosaveStatus {
    return this.#writes.status;
  }

  /** Reads one course's notes; the previous course's notes are cleared at once. A failed read throws (never an empty list). */
  async load(courseId: string): Promise<void> {
    const seq = ++this.#loadSeq;
    if (courseId !== this.#courseId) this.notes = [];
    this.#courseId = courseId;
    const notes = await participationNoteRepository.getByCourse(courseId, this.#key());
    if (seq === this.#loadSeq) this.notes = notes;
  }

  /** Starts over from notes loaded elsewhere (the page's shared load). */
  reset(courseId: string, notes: readonly ParticipationNoteRecord[]): void {
    this.#loadSeq++;
    this.#courseId = courseId;
    this.notes = [...notes];
  }

  /** Logs a new note for *studentId* on lesson *date*; undo erases it while fresh, else leaves a tombstone. */
  log(courseId: string, studentId: string, fields: Omit<NoteFields, 'date'>, date: string): Promise<NoteOutcome> {
    return this.#writes.run(async () => {
      const note: ParticipationNoteRecord = { id: crypto.randomUUID(), courseId, studentId, ...fields, date, recordedAt: nowIso() };
      this.#put(await participationNoteRepository.save(note, this.#key()));
      return this.#undoWith(() => this.#removeNow(note));
    });
  }

  /** Edits a note; the previous version stays in its history. Undo edits it back (both versions stay in the log). */
  edit(note: ParticipationNoteRecord, patch: Partial<NoteFields>): Promise<NoteOutcome> {
    return this.#writes.run(async () => {
      const before = this.#current(note);
      const saved = await this.#update(before, (n) => editNote(n, patch, nowIso()));
      if (saved === 'gone') return 'gone';
      return this.#undoWith(() => this.#update(this.#current(saved), (n) => editNote(n, fieldsOf(before), nowIso())));
    });
  }

  /** Deletes a note: a fresh one is erased for good (undo writes it again), any other becomes a tombstone (undo restores it as a new edit); a tombstone stays as it is. */
  remove(note: ParticipationNoteRecord): Promise<NoteOutcome> {
    return this.#writes.run(async () => {
      if (this.#current(note).deletedAt) return this.#undoWith(async () => undefined);
      const result = await this.#removeNow(this.#current(note));
      if (result === 'gone') return 'gone';
      if (result.erased) {
        const { createdAt: _created, updatedAt: _updated, ...again } = result.note;
        return this.#undoWith(async () => this.#put(await participationNoteRepository.save(again, this.#key())));
      }
      return this.#undoWith(() => this.#update(this.#current(result.note), (n) => restoreNote(n, nowIso())));
    });
  }

  /** The list's copy of *note*, else the caller's. */
  #current(note: ParticipationNoteRecord): ParticipationNoteRecord {
    return this.notes.find((n) => n.id === note.id) ?? note;
  }

  /** Erases the stored note while fresh, else tombstones it; read again first, so an edit made elsewhere is never erased. */
  async #removeNow(note: ParticipationNoteRecord): Promise<Removed | 'gone'> {
    const stored = await this.#reread(note);
    if (!stored) return 'gone';
    if (stored.deletedAt) return { erased: false, note: stored };
    if (isFresh(stored, nowIso()) && (await this.#erase(stored))) return { erased: true, note: stored };
    const saved = await this.#update(stored, (n) => tombstone(n, nowIso()));
    return saved === 'gone' ? 'gone' : { erased: false, note: saved };
  }

  /** Erases a fresh note; false when the server finds it no longer fresh (its clock decides), so the caller tombstones it instead. */
  async #erase(note: ParticipationNoteRecord): Promise<boolean> {
    try {
      await participationNoteRepository.erase(note.id);
    } catch (err) {
      if (err instanceof NoteNotFreshError) return false;
      throw err;
    }
    this.#drop(note.id);
    return true;
  }

  /** Writes *change* of *note* with compare-and-set; on a conflict reads the note again and applies *change* once more onto that copy. */
  async #update(note: ParticipationNoteRecord, change: Change): Promise<ParticipationNoteRecord | 'gone'> {
    try {
      return await this.#save(note, change);
    } catch (err) {
      if (!(err instanceof NoteConflictError)) throw err;
      const stored = await this.#reread(note);
      return stored ? this.#save(stored, change) : 'gone';
    }
  }

  async #save(note: ParticipationNoteRecord, change: Change): Promise<ParticipationNoteRecord> {
    const next = change(note);
    if (next === note) return note;
    const saved = await participationNoteRepository.save(next, this.#key(), { expectedUpdatedAt: note.updatedAt });
    this.#put(saved);
    return saved;
  }

  /** The note as stored now; null (and out of the list) when it was erased elsewhere. While its own write is queued or the server is out of reach, the list's copy is the newest: the writes that follow queue behind. */
  async #reread(note: ParticipationNoteRecord): Promise<ParticipationNoteRecord | null> {
    if (noteWritePending(note.id)) return this.#current(note);
    let stored: ParticipationNoteRecord | null;
    try {
      stored = await participationNoteRepository.get(note, this.#key());
    } catch (err) {
      if (isTransientError(err)) return this.#current(note);
      throw err;
    }
    if (stored) this.#put(stored);
    else this.#drop(note.id);
    return stored;
  }

  /** An undo that runs *work* in the queue. */
  #undoWith(work: () => Promise<unknown>): Undo {
    return async () => {
      await this.#writes.run(work);
    };
  }

  #put(note: ParticipationNoteRecord): void {
    if (this.#courseId && note.courseId !== this.#courseId) return;
    const at = this.notes.findIndex((n) => n.id === note.id);
    this.notes = at < 0 ? [...this.notes, note] : this.notes.map((n, i) => (i === at ? note : n));
  }

  #drop(id: string): void {
    this.notes = this.notes.filter((n) => n.id !== id);
  }
}
