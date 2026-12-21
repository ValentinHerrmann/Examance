/** The one write path for typed grades (issue #375, docs/dev/gradebook.md): writes run one after another, so each builds on the grade the previous one left, and every write hands back an undo. Used by the class list and the table's cell popover. */
import type { GradeEntryRecord, GradeItemRecord, GradingScheme, RubricCell } from '#lib/db/schema';
import { gradeEntryRepository, gradeItemRepository } from '#lib/repositories/gradebookRepository';
import type { AutosaveStatus } from '#lib/utils/autosave';
import { WriteQueue } from '#lib/utils/writeQueue.svelte';
import { newTrashGroup } from '#lib/trash/group';
import type { InheritWrite } from './teamRegrade';
import { saveMark } from './gradebookData';
import { rubricEntryValue } from './sheetUse';
import { compactCells, sleepCells, teamCells, teamModes } from './rubrics';
import { itemCourseScale, type Mark } from './scales';
import { markIsEmpty, teamEntries, teamTargets } from './teams';
import { confirmedAgent, isUnconfirmedAgentEntry } from './agentGrades';
import { collectedValues, patchAbsences, patchParts } from './collected';

export type { Mark } from './scales';

/** Puts back what a write changed; runs in the same queue. */
export type Undo = () => Promise<void>;

type Before = { studentId: string; entry: GradeEntryRecord | undefined };

/** What one write stores: a mark plus its note and, on a criterion sheet, the rows and whether the result was typed. */
type Written = Mark & Pick<GradeEntryRecord, 'note' | 'criteria' | 'override' | 'agent' | 'parts' | 'absences' | 'percent'>;

/** One student's change on a collected grade (issue #443): points per part (null clears), absence dates to add or remove, or back to the computed result. */
export interface CollectedChange {
  points?: Readonly<Record<string, number | null>>;
  addAbsences?: readonly string[];
  removeAbsences?: readonly string[];
  resetOverride?: boolean;
}

type Scale = Pick<GradingScheme, 'scale'>;

/** The collected fields of an entry, kept as they are. */
const collectedKept = (entry: GradeEntryRecord | undefined): Pick<Written, 'parts' | 'absences' | 'percent'> => ({ parts: entry?.parts, absences: entry?.absences, percent: entry?.percent });

/** Row changes of a criterion sheet: a cell to set, or null to clear the row. */
export type RubricPatch = Readonly<Record<string, RubricCell | null>>;

/** A typed mark on an item: on a criterion sheet it overrides the result (and an empty one gives it back to the rows); the rows always stay. */
function typed(item: GradeItemRecord, mark: Mark, current: GradeEntryRecord | undefined, note: string | undefined, scheme: Scale | null, joinedOn?: string): Written {
  if (item.collected) {
    // A typed grade overrides the computed one; an empty mark gives it back to the parts, which always stay (without a scheme the result waits for the next recompute).
    const override = mark.value !== undefined;
    const values = scheme ? collectedValues(item, scheme, { ...current, override, value: mark.value }, undefined, joinedOn) : { value: mark.value };
    return { ...collectedKept(current), ...values, tendency: override ? mark.tendency : undefined, note, override };
  }
  if (!item.rubric) return { ...mark, note };
  const override = mark.value !== undefined;
  const value = rubricEntryValue(item, current?.criteria, override ? mark.value : undefined, itemCourseScale(item, scheme));
  return { value, tendency: override ? mark.tendency : undefined, note, criteria: current?.criteria, override };
}

/** The rows after *patch*; a cell without `fromTeam` is the student's own, one without `dormant` counts again (#437). */
function patched(current: Readonly<Record<string, RubricCell>> | undefined, patch: RubricPatch): Record<string, RubricCell> {
  const next: Record<string, RubricCell> = { ...current };
  for (const [rowId, cell] of Object.entries(patch)) {
    if (cell) next[rowId] = { value: cell.value, text: cell.text, ...(cell.fromTeam ? { fromTeam: cell.fromTeam } : {}), ...(cell.dormant ? { dormant: true as const } : {}) };
    else delete next[rowId];
  }
  return compactCells(next);
}

/** Everything a write keeps of a grade, the AI mark included. */
const kept = (entry: GradeEntryRecord | undefined): Written => ({ value: entry?.value, symbol: entry?.symbol, tendency: entry?.tendency, takenFrom: entry?.takenFrom, note: entry?.note, criteria: entry?.criteria, override: entry?.override, agent: entry?.agent, ...collectedKept(entry) });

export class MarkWriter {
  entries = $state.raw<GradeEntryRecord[]>([]);
  stored = $state.raw<ReadonlySet<string>>(new Set());
  readonly #writes = new WriteQueue();
  readonly #key: () => CryptoKey | null;
  readonly #onChange: (item: GradeItemRecord, entries: GradeEntryRecord[]) => void;
  readonly #scheme: () => Scale | null;
  readonly #joinedOn: (studentId: string) => string | undefined;

  /** *onChange* learns every write: the item (now stored) and all grades as they are; *scheme* gives the course scale collected grades are computed on; *joinedOn* a late joiner's first day (`lateJoiners`), before which collected parts do not count. */
  constructor(key: () => CryptoKey | null, onChange: (item: GradeItemRecord, entries: GradeEntryRecord[]) => void, scheme: () => Scale | null = () => null, joinedOn: (studentId: string) => string | undefined = () => undefined) {
    this.#key = key;
    this.#onChange = onChange;
    this.#scheme = scheme;
    this.#joinedOn = joinedOn;
  }

  /** The day a late joiner joined, for collected grades; undefined for the first roster. */
  joinedOn(studentId: string): string | undefined {
    return this.#joinedOn(studentId);
  }

  /** Starts over from freshly loaded grades. */
  reset(entries: readonly GradeEntryRecord[], stored: ReadonlySet<string>): void {
    this.entries = [...entries];
    this.stored = new Set(stored);
  }

  /** The save status of the queue (`ui/SaveStatus`). */
  get status(): AutosaveStatus {
    return this.#writes.status;
  }

  entryOf(itemId: string, studentId: string): GradeEntryRecord | undefined {
    return this.entries.find((e) => e.itemId === itemId && e.studentId === studentId);
  }

  /** A tapped or typed mark replaces the grade and keeps its note; an empty mark without a note removes it. Only a take-over passes `takenFrom`; a typed mark clears it. */
  mark(item: GradeItemRecord, studentId: string, mark: Mark): Promise<Undo | null> {
    return this.#write(item, studentId, (current) => typed(item, mark, current, current?.note, this.#scheme(), this.#joinedOn(studentId)));
  }

  /** A note keeps the grade (and where it was taken from); an emptied note is removed. On an open AI suggestion a note is a teacher edit like any other write (owner decision, #467): it stays open, but the agent may no longer replace it. */
  saveNote(item: GradeItemRecord, studentId: string, note: string): Promise<Undo | null> {
    return this.#write(item, studentId, (current) => ({ value: current?.value, symbol: current?.symbol, tendency: current?.tendency, takenFrom: current?.takenFrom, note: note || undefined, criteria: current?.criteria, override: current?.override, ...collectedKept(current) }));
  }

  /** Removes the grade and its note. */
  clear(item: GradeItemRecord, studentId: string): Promise<Undo | null> {
    return this.#write(item, studentId, () => ({}));
  }

  /** Many marks for one item (a list import), with one undo for all of them; a mark without a note keeps the grade's note. */
  importMarks(item: GradeItemRecord, marks: readonly { studentId: string; mark: Mark; note?: string }[]): Promise<Undo | null> {
    return this.#writes.run(async () => {
      const before = marks.map((m) => ({ studentId: m.studentId, entry: this.entryOf(item.id, m.studentId) }));
      for (const m of marks) {
        const current = this.entryOf(item.id, m.studentId);
        await this.#apply(item, m.studentId, typed(item, m.mark, current, m.note ?? current?.note, this.#scheme(), this.#joinedOn(m.studentId)), current); // NOSONAR: one grade at a time, each on the one before
      }
      return this.#undo(item, before);
    });
  }

  /** The team's grade for every member in *memberIds* (the course's current members; a team's stored list may hold students who left or were deleted) who has none of their own; an empty mark removes the team's copies, keeping their notes. */
  markTeam(item: GradeItemRecord, teamId: string, mark: Mark, memberIds?: readonly string[]): Promise<Undo | null> {
    return this.#writes.run(async () => {
      const team = item.teams?.find((x) => x.id === teamId);
      if (!team) return null;
      if (markIsEmpty(mark)) {
        const copies = teamTargets(team, item.id, this.entries, memberIds).filter((x) => x.current);
        for (const { studentId, current } of copies) await this.#apply(item, studentId, { note: current?.note }, current); // NOSONAR: one grade at a time
        return copies.length ? this.#undo(item, copies.map(({ studentId, current }) => ({ studentId, entry: current }))) : null;
      }
      if (!this.stored.has(item.id)) await gradeItemRepository.save(item, this.#key());
      const written = teamEntries(team, item.id, mark, this.entries, undefined, memberIds);
      const before = written.map((e) => ({ studentId: e.studentId, entry: this.entryOf(item.id, e.studentId) }));
      for (const entry of written) {
        await gradeEntryRepository.save(entry, this.#key()); // NOSONAR: one grade at a time, in team order
        // Each copy at once: after a failure, a retry must update the copies already stored instead of creating them again.
        this.#remember(item, [...this.entries.filter((e) => e.id !== entry.id), entry]);
      }
      return this.#undo(item, before);
    });
  }

  /** Rows of a criterion sheet for one student (issue #387); the result follows unless it was typed. */
  rubric(item: GradeItemRecord, studentId: string, patch: RubricPatch): Promise<Undo | null> {
    return this.#write(item, studentId, (current) => {
      const criteria = patched(current?.criteria, patch);
      const value = rubricEntryValue(item, criteria, current?.override ? current.value : undefined, itemCourseScale(item, this.#scheme()));
      return { value, tendency: current?.override ? current.tendency : undefined, note: current?.note, criteria, override: current?.override };
    });
  }

  /** A group edit's grade changes (issue #434, `teamRegrade.ts`): every grade of *clearedIds* on *items* goes to the trash as one group, then joiners get their group's shared rows (only those *stillIn* it when the write runs); null when a write failed. */
  regroup(items: readonly GradeItemRecord[], clearedIds: readonly string[], inherit: readonly InheritWrite[], stillIn: (w: InheritWrite) => boolean = () => true): Promise<true | null> {
    return this.#writes.run(async () => {
      const cleared = new Set(clearedIds);
      const group = newTrashGroup();
      for (const item of items) {
        for (const entry of this.entries.filter((e) => e.itemId === item.id && cleared.has(e.studentId))) {
          await gradeEntryRepository.delete(entry.id, { group }); // NOSONAR: one grade at a time
          // Each delete at once: a later failure must leave `entries` true to what is stored.
          this.#remember(item, this.entries.filter((e) => e.id !== entry.id));
        }
      }
      for (const { item, studentId, cells } of inherit.filter(stillIn)) {
        const current = this.entryOf(item.id, studentId);
        const criteria = patched(current?.criteria, cells);
        await this.#apply(item, studentId, { value: rubricEntryValue(item, criteria, undefined, itemCourseScale(item, this.#scheme())), criteria }, current); // NOSONAR: one grade at a time
      }
      return true as const;
    });
  }

  /** A use's columns got a new sheet snapshot (issues #387, #437): *dormant* rows (per column and student) stop counting, every result not typed is recomputed; null when a write failed. */
  resheet(items: readonly GradeItemRecord[], dormant: ReadonlyMap<string, ReadonlyMap<string, readonly string[]>> = new Map()): Promise<true | null> {
    return this.#writes.run(async () => {
      for (const item of items) {
        for (const current of this.entries.filter((e) => e.itemId === item.id && e.criteria)) {
          const rows = dormant.get(item.id)?.get(current.studentId) ?? [];
          const criteria = rows.length && current.criteria ? sleepCells(current.criteria, rows) : current.criteria;
          const value = current.override ? current.value : rubricEntryValue(item, criteria, undefined, itemCourseScale(item, this.#scheme()));
          if (value === current.value && criteria === current.criteria) continue;
          await this.#apply(item, current.studentId, { ...kept(current), value, criteria }, current); // NOSONAR: one grade at a time
        }
      }
      return true as const;
    });
  }

  /** Points, absences or the override of collected grades (issue #443), many students at once with one undo; the result follows unless it was typed. */
  collected(item: GradeItemRecord, changes: ReadonlyMap<string, CollectedChange>): Promise<Undo | null> {
    return this.#writes.run(async () => {
      const scheme = this.#scheme();
      if (!item.collected || !scheme || !changes.size) return null;
      const before: Before[] = [];
      for (const [studentId, change] of changes) {
        const current = this.entryOf(item.id, studentId);
        const parts = change.points ? patchParts(current?.parts, change.points) : current?.parts;
        const absences = change.addAbsences || change.removeAbsences ? patchAbsences(current?.absences, change.addAbsences ?? [], change.removeAbsences) : current?.absences;
        const override = change.resetOverride ? undefined : current?.override;
        const data = { parts, absences, override, value: current?.value };
        before.push({ studentId, entry: current });
        await this.#apply(item, studentId, { ...kept(current), parts, absences, override, tendency: override ? current?.tendency : undefined, ...collectedValues(item, scheme, data, undefined, this.#joinedOn(studentId)) }, current); // NOSONAR: one grade at a time
      }
      return this.#undo(item, before);
    });
  }

  /** Every collected result of *item* computed again (parts, rules, lesson times, key or today's date changed); *studentIds* (the active members) get a result even without points yet, since a missing part counts as 0; typed overrides stay. Null when a write failed. */
  collectedRecompute(item: GradeItemRecord, studentIds: readonly string[] = []): Promise<true | null> {
    return this.#writes.run(async () => {
      const scheme = this.#scheme();
      if (!item.collected || !scheme) return true as const;
      const ids = new Set([...this.entries.filter((e) => e.itemId === item.id).map((e) => e.studentId), ...studentIds]);
      for (const studentId of ids) {
        const current = this.entryOf(item.id, studentId);
        const values = collectedValues(item, scheme, current ?? {}, undefined, this.#joinedOn(studentId));
        if (values.value === current?.value && values.percent === current?.percent) continue;
        await this.#apply(item, studentId, { ...kept(current), ...values }, current); // NOSONAR: one grade at a time
      }
      return true as const;
    });
  }

  /** Confirms the AI suggestion on one student's grade (GDPR Art. 22: one by one, never in bulk); the grade then counts, and keeps its AI mark. */
  confirmAgent(item: GradeItemRecord, studentId: string): Promise<Undo | null> {
    if (!isUnconfirmedAgentEntry(this.entryOf(item.id, studentId))) return Promise.resolve(null);
    return this.#write(item, studentId, (current) => ({ ...kept(current), agent: current?.agent && confirmedAgent(current.agent) }));
  }

  /** Rows of a criterion sheet for a whole team: common rows reach every member in *memberIds* (as in `markTeam`), shared-but-changeable rows only members still on the team's value, individual rows nobody. */
  rubricTeam(item: GradeItemRecord, teamId: string, patch: RubricPatch, memberIds?: readonly string[]): Promise<Undo | null> {
    return this.#writes.run(async () => {
      const team = item.teams?.find((x) => x.id === teamId);
      if (!team || !item.rubric) return null;
      const modes = teamModes(item.rubric.content.grades.find((g) => g.id === item.rubric?.gradeId));
      const cells = Object.fromEntries(Object.entries(patch).map(([rowId, cell]) => [rowId, cell ?? {}]));
      const before: Before[] = [];
      const reachable = new Set(memberIds ?? team.memberIds);
      for (const studentId of team.memberIds.filter((id) => reachable.has(id))) {
        const current = this.entryOf(item.id, studentId);
        const criteria = teamCells(team.id, modes, cells, current?.criteria);
        if (!criteria) continue;
        before.push({ studentId, entry: current });
        const value = rubricEntryValue(item, criteria, current?.override ? current.value : undefined, itemCourseScale(item, this.#scheme()));
        await this.#apply(item, studentId, { value, tendency: current?.override ? current.tendency : undefined, note: current?.note, criteria, override: current?.override }, current); // NOSONAR: one member at a time
      }
      return before.length ? this.#undo(item, before) : null;
    });
  }

  /** A team copy stays marked as one, so a later team grade still reaches it. */
  async #keepTeamMark(item: GradeItemRecord, studentId: string, teamId: string): Promise<void> {
    const restored = this.entryOf(item.id, studentId);
    if (!restored) return;
    await gradeEntryRepository.save({ ...restored, fromTeam: teamId }, this.#key());
    this.#remember(item, this.entries.map((e) => (e === restored ? { ...restored, fromTeam: teamId } : e)));
  }

  #write(item: GradeItemRecord, studentId: string, build: (current: GradeEntryRecord | undefined) => Written): Promise<Undo | null> {
    return this.#writes.run(async () => {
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
      await this.#writes.run(async () => {
        for (const { studentId, entry } of before) {
          const now = this.entryOf(item.id, studentId);
          const back = entry ? kept(entry) : {};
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
