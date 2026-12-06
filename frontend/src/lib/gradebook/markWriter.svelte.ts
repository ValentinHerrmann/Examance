/** The one write path for typed grades (issue #375, docs/dev/gradebook.md): writes run one after another, so each builds on the grade the previous one left, and every write hands back an undo. Used by the class list and the table's cell popover. */
import type { GradeEntryRecord, GradeItemRecord, RubricCell } from '#lib/db/schema';
import { gradeEntryRepository, gradeItemRepository } from '#lib/repositories/gradebookRepository';
import type { AutosaveStatus } from '#lib/utils/autosave';
import { rubricEntryValue, saveMark } from './gradebookData';
import { compactCells, teamCells, teamModes } from './rubrics';
import type { Mark } from './scales';
import { teamEntries } from './teams';

export type { Mark } from './scales';

/** Puts back what a write changed; runs in the same queue. */
export type Undo = () => Promise<void>;

type Before = { studentId: string; entry: GradeEntryRecord | undefined };

/** What one write stores: a mark plus its note and, on a criterion sheet, the rows and whether the result was typed. */
type Written = Mark & Pick<GradeEntryRecord, 'note' | 'criteria' | 'override' | 'date'>;

/** Row changes of a criterion sheet: a cell to set, or null to clear the row. */
export type RubricPatch = Readonly<Record<string, RubricCell | null>>;

/** A typed mark on an item: on a criterion sheet it overrides the result (and an empty one gives it back to the rows); the rows always stay. */
function typed(item: GradeItemRecord, mark: Mark, current: GradeEntryRecord | undefined, note: string | undefined): Written {
  if (!item.rubric) return { ...mark, note };
  const override = mark.value !== undefined;
  const value = rubricEntryValue(item, current?.criteria, override ? mark.value : undefined);
  return { value, tendency: override ? mark.tendency : undefined, note, criteria: current?.criteria, override };
}

/** The rows after *patch*; a cell without `fromTeam` is the student's own. */
function patched(current: Readonly<Record<string, RubricCell>> | undefined, patch: RubricPatch): Record<string, RubricCell> {
  const next: Record<string, RubricCell> = { ...current };
  for (const [rowId, cell] of Object.entries(patch)) {
    if (cell) next[rowId] = { value: cell.value, text: cell.text, ...(cell.fromTeam ? { fromTeam: cell.fromTeam } : {}) };
    else delete next[rowId];
  }
  return compactCells(next);
}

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
    return this.#write(item, studentId, (current) => typed(item, mark, current, current?.note));
  }

  /** A note keeps the grade; an emptied note is removed. */
  saveNote(item: GradeItemRecord, studentId: string, note: string): Promise<Undo | null> {
    return this.#write(item, studentId, (current) => ({ value: current?.value, symbol: current?.symbol, tendency: current?.tendency, note: note || undefined, criteria: current?.criteria, override: current?.override }));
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
        await this.#apply(item, m.studentId, typed(item, m.mark, current, m.note ?? current?.note), current); // NOSONAR: one grade at a time, each on the one before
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

  /** Rows of a criterion sheet for one student (issue #387); the result follows unless it was typed. */
  rubric(item: GradeItemRecord, studentId: string, patch: RubricPatch): Promise<Undo | null> {
    return this.#write(item, studentId, (current) => {
      const criteria = patched(current?.criteria, patch);
      const value = rubricEntryValue(item, criteria, current?.override ? current.value : undefined);
      return { value, tendency: current?.override ? current.tendency : undefined, note: current?.note, criteria, override: current?.override };
    });
  }

  /** Rows of a criterion sheet for a whole team: common rows reach every member, shared-but-changeable rows only members still on the team's value, individual rows nobody. */
  rubricTeam(item: GradeItemRecord, teamId: string, patch: RubricPatch): Promise<Undo | null> {
    return this.#run(async () => {
      const team = item.teams?.find((x) => x.id === teamId);
      if (!team || !item.rubric) return null;
      const modes = teamModes(item.rubric.content.grades.find((g) => g.id === item.rubric?.gradeId));
      const cells = Object.fromEntries(Object.entries(patch).map(([rowId, cell]) => [rowId, cell ?? {}]));
      const before: Before[] = [];
      for (const studentId of team.memberIds) {
        const current = this.entryOf(item.id, studentId);
        const criteria = teamCells(team.id, modes, cells, current?.criteria);
        if (!criteria) continue;
        before.push({ studentId, entry: current });
        const value = rubricEntryValue(item, criteria, current?.override ? current.value : undefined);
        await this.#apply(item, studentId, { value, tendency: current?.override ? current.tendency : undefined, note: current?.note, criteria, override: current?.override }, current); // NOSONAR: one member at a time
      }
      return before.length ? this.#undo(item, before) : null;
    });
  }

  /** The date of every item of a sheet use for *studentIds* (a presentation day); null clears it, so the item's date counts again. */
  dates(items: readonly GradeItemRecord[], studentIds: readonly string[], date: string | null): Promise<Undo | null> {
    return this.#run(async () => {
      const undos: Undo[] = [];
      for (const item of items) {
        const before: Before[] = [];
        for (const studentId of studentIds) {
          const current = this.entryOf(item.id, studentId);
          if ((current?.date ?? '') === (date ?? '')) continue;
          before.push({ studentId, entry: current });
          const keep = current ? { value: current.value, symbol: current.symbol, tendency: current.tendency, note: current.note, criteria: current.criteria, override: current.override } : {};
          await this.#apply(item, studentId, { ...keep, date: date ?? '' }, current); // NOSONAR: one grade at a time
          if (current?.fromTeam) await this.#keepTeamMark(item, studentId, current.fromTeam); // NOSONAR: as above
        }
        if (before.length) undos.push(this.#undo(item, before));
      }
      return undos.length ? async () => { for (const undo of undos) await undo(); } : null; // NOSONAR: in order
    });
  }

  /** A team copy stays marked as one, so a later team grade still reaches it. */
  async #keepTeamMark(item: GradeItemRecord, studentId: string, teamId: string): Promise<void> {
    const restored = this.entryOf(item.id, studentId);
    if (!restored) return;
    await gradeEntryRepository.save({ ...restored, fromTeam: teamId }, this.#key());
    this.#remember(item, this.entries.map((e) => (e === restored ? { ...restored, fromTeam: teamId } : e)));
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

  #write(item: GradeItemRecord, studentId: string, build: (current: GradeEntryRecord | undefined) => Written): Promise<Undo | null> {
    return this.#run(async () => {
      const current = this.entryOf(item.id, studentId);
      await this.#apply(item, studentId, build(current), current);
      return this.#undo(item, [{ studentId, entry: current }]);
    });
  }

  async #apply(item: GradeItemRecord, studentId: string, next: Written, current: GradeEntryRecord | undefined): Promise<void> {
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
          const back = entry ? { value: entry.value, symbol: entry.symbol, tendency: entry.tendency, note: entry.note, criteria: entry.criteria, override: entry.override, date: entry.date ?? '' } : { date: '' };
          await this.#apply(item, studentId, back, now); // NOSONAR: one grade at a time
          if (entry?.fromTeam) await this.#keepTeamMark(item, studentId, entry.fromTeam); // NOSONAR: as above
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
