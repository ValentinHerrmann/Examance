/** The one write path for typed grades (issue #375, docs/dev/gradebook.md): writes run one after another, so each builds on the grade the previous one left, and every write hands back an undo. Used by the class list and the table's cell popover. */
import type { GradeEntryRecord, GradeItemRecord } from '#lib/db/schema';
import { gradeEntryRepository, gradeItemRepository } from '#lib/repositories/gradebookRepository';
import type { AutosaveStatus } from '#lib/utils/autosave';
import { saveMark } from './gradebookData';
import type { Mark } from './scales';
import { teamEntries } from './teams';

export type { Mark } from './scales';

/** Puts back what a write changed; runs in the same queue. */
export type Undo = () => Promise<void>;

type Before = { studentId: string; entry: GradeEntryRecord | undefined };

export class MarkWriter {
  entries = $state.raw<GradeEntryRecord[]>([]);
  stored = $state.raw<ReadonlySet<string>>(new Set());
  status = $state<AutosaveStatus>({ state: 'idle', error: '' });
  #queue: Promise<void> = Promise.resolve();
  readonly #key: () => CryptoKey | null;
  readonly #onChange: (item: GradeItemRecord, entries: GradeEntryRecord[]) => void;

  /** *onChange* learns every write: the item (now stored) and all grades as they are. */
  constructor(key: () => CryptoKey | null, onChange: (item: GradeItemRecord, entries: GradeEntryRecord[]) => void) {
    this.#key = key;
    this.#onChange = onChange;
  }

  /** Starts over from freshly loaded grades. */
  reset(entries: readonly GradeEntryRecord[], stored: ReadonlySet<string>): void {
    this.entries = [...entries];
    this.stored = new Set(stored);
  }

  entryOf(itemId: string, studentId: string): GradeEntryRecord | undefined {
    return this.entries.find((e) => e.itemId === itemId && e.studentId === studentId);
  }

  /** A tapped or typed mark replaces the grade and keeps its note; an empty mark without a note removes it. */
  mark(item: GradeItemRecord, studentId: string, mark: Mark): Promise<Undo | null> {
    return this.#write(item, studentId, (current) => ({ ...mark, note: current?.note }));
  }

  /** A note keeps the grade; an emptied note is removed. */
  saveNote(item: GradeItemRecord, studentId: string, note: string): Promise<Undo | null> {
    return this.#write(item, studentId, (current) => ({ value: current?.value, symbol: current?.symbol, tendency: current?.tendency, note: note || undefined }));
  }

  /** Removes the grade and its note. */
  clear(item: GradeItemRecord, studentId: string): Promise<Undo | null> {
    return this.#write(item, studentId, () => ({}));
  }

  /** Many marks for one item (a list import), with one undo for all of them; a mark without a note keeps the grade's note. */
  importMarks(item: GradeItemRecord, marks: readonly { studentId: string; mark: Mark; note?: string }[]): Promise<Undo | null> {
    return this.#run(async () => {
      const before = marks.map((m) => ({ studentId: m.studentId, entry: this.entryOf(item.id, m.studentId) }));
      for (const m of marks) {
        const current = this.entryOf(item.id, m.studentId);
        await this.#apply(item, m.studentId, { ...m.mark, note: m.note ?? current?.note }, current); // NOSONAR: one grade at a time, each on the one before
      }
      return this.#undo(item, before);
    });
  }

  /** The team's grade for every member who has none of their own. */
  markTeam(item: GradeItemRecord, teamId: string, mark: Mark): Promise<Undo | null> {
    return this.#run(async () => {
      const team = item.teams?.find((x) => x.id === teamId);
      if (!team) return null;
      if (!this.stored.has(item.id)) await gradeItemRepository.save(item, this.#key());
      const written = teamEntries(team, item.id, mark, this.entries);
      const before = written.map((e) => ({ studentId: e.studentId, entry: this.entryOf(item.id, e.studentId) }));
      for (const entry of written) await gradeEntryRepository.save(entry, this.#key()); // NOSONAR: one grade at a time, in team order
      const ids = new Set(written.map((e) => e.id));
      this.#remember(item, [...this.entries.filter((e) => !ids.has(e.id)), ...written]);
      return this.#undo(item, before);
    });
  }

  #run<T>(work: () => Promise<T>): Promise<T | null> {
    const next = this.#queue.then(async () => {
      this.status = { state: 'saving', error: '' };
      try {
        const result = await work();
        this.status = { state: 'saved', error: '' };
        return result;
      } catch (err) {
        this.status = { state: 'error', error: err instanceof Error ? err.message : String(err) };
        return null;
      }
    });
    this.#queue = next.then(() => undefined);
    return next;
  }

  #write(item: GradeItemRecord, studentId: string, build: (current: GradeEntryRecord | undefined) => Mark & { note?: string }): Promise<Undo | null> {
    return this.#run(async () => {
      const current = this.entryOf(item.id, studentId);
      await this.#apply(item, studentId, build(current), current);
      return this.#undo(item, [{ studentId, entry: current }]);
    });
  }

  async #apply(item: GradeItemRecord, studentId: string, next: Mark & { note?: string }, current: GradeEntryRecord | undefined): Promise<void> {
    const saved = await saveMark(item, this.stored, studentId, next, current, this.#key());
    const rest = this.entries.filter((e) => e !== current);
    this.#remember(item, saved ? [...rest, saved] : rest);
  }

  /** Writes each student's grade back as it was before (or removes the new one). */
  #undo(item: GradeItemRecord, before: readonly Before[]): Undo {
    return async () => {
      await this.#run(async () => {
        for (const { studentId, entry } of before) {
          const now = this.entryOf(item.id, studentId);
          const back = entry ? { value: entry.value, symbol: entry.symbol, tendency: entry.tendency, note: entry.note } : {};
          await this.#apply(item, studentId, back, now); // NOSONAR: one grade at a time
          if (entry?.fromTeam) {
            // A team copy stays marked as one, so a later team grade still reaches it.
            const restored = this.entryOf(item.id, studentId);
            if (restored) {
              await gradeEntryRepository.save({ ...restored, fromTeam: entry.fromTeam }, this.#key()); // NOSONAR: as above
              this.#remember(item, this.entries.map((e) => (e === restored ? { ...restored, fromTeam: entry.fromTeam } : e)));
            }
          }
        }
      });
    };
  }

  #remember(item: GradeItemRecord, next: GradeEntryRecord[]): void {
    this.stored = new Set([...this.stored, item.id]);
    this.entries = next;
    this.#onChange(item, next);
  }
}
