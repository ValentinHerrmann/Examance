/** Participation notes (issue #389, docs/dev/participation.md): ranges, counts, the suggested grade, edits with history and the CSV of the legal log. Pure: no stores, i18n or repositories. */
import type { GradingScheme, ParticipationNoteRecord, ParticipationNoteVersion, ParticipationRange } from '#lib/db/schema';
import { formatGrade } from '#lib/gradebook/scales';
import { compareCodeUnits } from '#lib/utils/compare';
import { compareText } from '#lib/utils/listSort';
import { round2 } from '#lib/utils/decimals';

/** The fields a teacher types; everything else of a note is bookkeeping. */
export type NoteFields = Pick<ParticipationNoteRecord, 'date' | 'symbol' | 'value' | 'tendency' | 'comment'>;

/** A note's mark: a symbol, or a direct grade with an optional tendency. */
export type NoteMark = Pick<NoteFields, 'symbol' | 'value' | 'tendency'>;

/** A note deleted this long after it was typed, and never edited, is erased for good instead of leaving a tombstone. */
export const FRESH_MINUTES = 100;
const FRESH_MS = FRESH_MINUTES * 60_000;

const FIELDS: readonly (keyof NoteFields)[] = ['date', 'symbol', 'value', 'tendency', 'comment'];

/** Not deleted and readable. */
export function isLive(note: ParticipationNoteRecord): boolean {
  return !note.deletedAt && !note.decryptFailed;
}

/** Notes whose lesson date lies in *range* (inclusive); unreadable notes have no date and are kept, so counts can flag them. */
export function notesInRange<T extends ParticipationNoteRecord>(notes: readonly T[], range: Pick<ParticipationRange, 'from' | 'to'>): T[] {
  return notes.filter((n) => n.decryptFailed || (!!n.date && n.date >= range.from && n.date <= range.to));
}

/** `count`: live notes, notes worth nothing included, tombstones excluded; `unreadable`: notes that failed to open (never in `count`, shown beside it). */
export function entryCount(notes: readonly ParticipationNoteRecord[]): { count: number; unreadable: number } {
  let count = 0;
  let unreadable = 0;
  for (const note of notes) {
    if (note.decryptFailed) unreadable++;
    else if (!note.deletedAt) count++;
  }
  return { count, unreadable };
}

/** What a note counts on the course scale: its symbol's value first, else its direct grade; null when it counts nothing. */
export function noteValue(note: Pick<ParticipationNoteRecord, 'symbol' | 'value'>, scheme: Pick<GradingScheme, 'symbols'>): number | null {
  if (note.symbol) {
    const mapped = scheme.symbols.find((s) => s.symbol === note.symbol)?.value;
    if (typeof mapped === 'number') return mapped;
  }
  return typeof note.value === 'number' && Number.isFinite(note.value) ? note.value : null;
}

/** Points of a note's symbol in points mode; null for notes without a symbol that carries points. */
function notePoints(note: ParticipationNoteRecord, scheme: Pick<GradingScheme, 'symbols'>): number | null {
  const points = note.symbol ? scheme.symbols.find((s) => s.symbol === note.symbol)?.points : undefined;
  return typeof points === 'number' && Number.isFinite(points) ? points : null;
}

export interface Suggestion {
  /** The suggested grade on the course scale (two decimals in mean mode); null when nothing counts. */
  value: number | null;
  /** Live notes in the range (`entryCount`). */
  count: number;
  /** Fewer notes than the range's `minEntries`. */
  belowMin: boolean;
  /** Points mode: the sum of symbol points; null in mean mode or without any note carrying points. */
  points: number | null;
}

/** The highest threshold reached by *sum*; null when none is. */
function thresholdValue(sum: number, scheme: Pick<GradingScheme, 'participation'>): number | null {
  let best: { minPoints: number; value: number } | null = null;
  for (const t of scheme.participation?.thresholds ?? []) {
    if (t.minPoints <= sum && (!best || t.minPoints > best.minPoints)) best = t;
  }
  return best?.value ?? null;
}

/** The suggested grade of *range*: mean mode averages the valued notes; points mode sums the symbol points (direct grades count nothing there) and maps the sum through the thresholds. */
export function suggestion(notes: readonly ParticipationNoteRecord[], scheme: Pick<GradingScheme, 'symbols' | 'participation'>, range: ParticipationRange): Suggestion {
  const live = notesInRange(notes, range).filter(isLive);
  const count = live.length;
  const belowMin = range.minEntries !== undefined && count < range.minEntries;
  if (scheme.participation?.calc === 'points') {
    const points = live.map((n) => notePoints(n, scheme)).filter((p): p is number => p !== null);
    if (!points.length) return { value: null, count, belowMin, points: null };
    const sum = points.reduce((a, b) => a + b, 0);
    return { value: thresholdValue(sum, scheme), count, belowMin, points: sum };
  }
  const values = live.map((n) => noteValue(n, scheme)).filter((v): v is number => v !== null);
  const value = values.length ? round2(values.reduce((a, b) => a + b, 0) / values.length) : null;
  return { value, count, belowMin, points: null };
}

/** One student's figures for a list or seat: live notes, unreadable ones, the marks as read (lesson date order, comment-only notes left out), whether a note carries a comment and, with a period, its suggestion. */
export interface StudentStats {
  count: number;
  unreadable: number;
  marks: string[];
  commented: boolean;
  suggestion: Suggestion | null;
}

type StatsScheme = Pick<GradingScheme, 'symbols' | 'participation' | 'scale' | 'tendencies'>;

const byLessonDate = (a: ParticipationNoteRecord, b: ParticipationNoteRecord) => compareCodeUnits(a.date ?? '', b.date ?? '') || compareCodeUnits(a.recordedAt ?? '', b.recordedAt ?? '');

/** Figures of one student's notes (already inside *range* when given). */
export function studentStats(own: readonly ParticipationNoteRecord[], scheme: StatsScheme, range?: ParticipationRange): StudentStats {
  const live = own.filter(isLive).sort(byLessonDate);
  return {
    ...entryCount(own),
    marks: live.map((n) => markText(n, scheme)).filter(Boolean),
    commented: live.some((n) => !!n.comment?.trim()),
    suggestion: range ? suggestion(own, scheme, range) : null,
  };
}

/** Notes grouped by student id, in their given order. */
export function notesByStudent<T extends ParticipationNoteRecord>(notes: readonly T[]): Map<string, T[]> {
  const byStudent = new Map<string, T[]>();
  for (const note of notes) {
    const own = byStudent.get(note.studentId);
    if (own) own.push(note);
    else byStudent.set(note.studentId, [note]);
  }
  return byStudent;
}

/** Figures per student id: notes inside *range* when given (with its suggestion), else every note; students without notes are absent (use `studentStats([])`). */
export function statsByStudent(notes: readonly ParticipationNoteRecord[], scheme: StatsScheme, range?: ParticipationRange): Map<string, StudentStats> {
  const byStudent = notesByStudent(range ? notesInRange(notes, range) : notes);
  return new Map([...byStudent].map(([id, own]) => [id, studentStats(own, scheme, range)]));
}

/** The note's typed fields as one history version replaced at *at*. */
function versionOf(note: ParticipationNoteRecord, at: string): ParticipationNoteVersion {
  return { at, date: note.date ?? '', symbol: note.symbol, value: note.value, tendency: note.tendency, comment: note.comment, deletedAt: note.deletedAt };
}

/** Applies *patch* and keeps the previous version in `history`; a patch that changes nothing returns the note itself. Keys set to undefined clear the field. */
export function editNote(note: ParticipationNoteRecord, patch: Partial<NoteFields>, now: string): ParticipationNoteRecord {
  const changed = FIELDS.some((f) => f in patch && patch[f] !== note[f]);
  if (!changed) return note;
  return { ...note, ...patch, history: [...(note.history ?? []), versionOf(note, now)], editedAt: now };
}

/** Marks the note deleted; it stays in the log struck through. */
export function tombstone(note: ParticipationNoteRecord, now: string): ParticipationNoteRecord {
  return { ...note, deletedAt: now };
}

/** Brings a tombstone back as a new edit: the deleted version goes into `history` with its `deletedAt`. */
export function restoreNote(note: ParticipationNoteRecord, now: string): ParticipationNoteRecord {
  if (!note.deletedAt) return note;
  return { ...note, deletedAt: undefined, history: [...(note.history ?? []), versionOf(note, now)], editedAt: now };
}

/** Within `FRESH_MINUTES` of `recordedAt` and never edited: a delete erases it for good. */
export function isFresh(note: ParticipationNoteRecord, now: string): boolean {
  if (note.editedAt || note.history?.length || !note.recordedAt) return false;
  // A recordedAt in the future (a clock running ahead) never counts as fresh, or it would stay erasable for too long.
  const age = Date.parse(now) - Date.parse(note.recordedAt);
  return age >= 0 && age <= FRESH_MS;
}

/** English like the grades CSV (a machine-readable interchange format); pass translated labels as *header* to `notesCsvRows`. */
export const NOTES_CSV_HEADER: readonly string[] = ['Student', 'Lesson date', 'Mark', 'Comment', 'Recorded at', 'Version time', 'Status', 'Deleted at'];

/** Status cell of a CSV row. */
export type NoteCsvStatus = 'current' | 'superseded' | 'deleted' | 'unreadable';

/** How a note's mark reads: its symbol, else its direct grade (tendency only where the scheme shows tendencies); empty for a comment-only note. */
export function markText(v: Pick<ParticipationNoteRecord, 'symbol' | 'value' | 'tendency'>, scheme?: Pick<GradingScheme, 'scale' | 'tendencies'>): string {
  if (v.symbol) return v.symbol;
  if (typeof v.value !== 'number') return '';
  const tendency = scheme?.scale === 'grades' && !scheme.tendencies ? undefined : v.tendency;
  return formatGrade(v.value, tendency);
}

/** One student's note as rows: every earlier version (oldest first), then the current one; "Version time" is when that version was written. */
function rowsOfNote(note: ParticipationNoteRecord, name: string, scheme?: Pick<GradingScheme, 'scale' | 'tendencies'>): string[][] {
  if (note.decryptFailed) return [[name, '', '', '', '', '', 'unreadable', '']];
  const recorded = note.recordedAt ?? '';
  const history = note.history ?? [];
  const rows = history.map((v, i) => {
    const status: NoteCsvStatus = v.deletedAt ? 'deleted' : 'superseded';
    return [name, v.date, markText(v, scheme), v.comment ?? '', recorded, i === 0 ? recorded : history[i - 1].at, status, v.deletedAt ?? ''];
  });
  const status: NoteCsvStatus = note.deletedAt ? 'deleted' : 'current';
  const writtenAt = history.at(-1)?.at ?? recorded;
  rows.push([name, note.date ?? '', markText(note, scheme), note.comment ?? '', recorded, writtenAt, status, note.deletedAt ?? '']);
  return rows;
}

/** The legal log as CSV cells: every note with every version and every tombstone, by student name, then by `recordedAt`. Feed to `csvBytes`. */
export function notesCsvRows(
  notes: readonly ParticipationNoteRecord[],
  nameOf: (studentId: string) => string,
  scheme?: Pick<GradingScheme, 'scale' | 'tendencies'>,
  header: readonly string[] = NOTES_CSV_HEADER
): { header: string[]; rows: string[][] } {
  const named = notes.map((note) => ({ note, name: nameOf(note.studentId) }));
  named.sort(
    (a, b) =>
      compareText(a.name, b.name) ||
      compareCodeUnits(a.note.studentId, b.note.studentId) ||
      compareCodeUnits(a.note.recordedAt ?? '', b.note.recordedAt ?? '') ||
      compareCodeUnits(a.note.id, b.note.id)
  );
  return { header: [...header], rows: named.flatMap(({ note, name }) => rowsOfNote(note, name, scheme)) };
}
