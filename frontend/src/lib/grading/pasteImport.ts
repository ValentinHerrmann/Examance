/** Pure parts of the pasted score import (`manual-grading/PasteImportModal`): cells, header columns and student matching (issue #483). */
import type { ExerciseRecord, StudentRecord } from '#lib/db/schema';
import { parseCsv } from '#lib/lms/contacts';
import { parseDecimal } from '#lib/utils/parseDecimal';

/** Cells pasted from a spreadsheet: tab-separated, quoted cells may hold tabs and line breaks. */
export function pastedCells(text: string): string[][] {
  return parseCsv(text, '\t');
}

const ID_WORDS = new Set(['id', 'nr', 'no', 'nummer', 'number', 'matrikel', 'matrikelnummer', 'matrikelnr', 'matnr', 'kennung', 'identifier']);
const NAME_WORDS = new Set(['name', 'nachname', 'surname', 'lastname', 'fullname', 'student', 'studentin', 'schüler', 'schülerin', 'schülerinnen', 'schueler', 'schuelerin', 'schuelerinnen', 'teilnehmer', 'teilnehmerin']);
const FIRST_NAME_WORDS = new Set(['vorname', 'first', 'firstname', 'given']);

const words = (cell: string) => cell.toLocaleLowerCase('de').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

export interface PastedColumns {
  /** Column of the student name (the first non-ID column when the header names none). */
  name: number;
  /** Column of the student ID, -1 for none. */
  number: number;
  /** Whether the first row is a header (skipped on import). */
  header: boolean;
}

/** Name and ID columns from the first row: whole words only ("Candidate" is no ID), an ID column is never the name, a last-name column beats a first-name one, and the first match wins. */
export function detectColumns(firstRow: readonly string[]): PastedColumns {
  const tokens = firstRow.map(words);
  const number = tokens.findIndex((w) => w.some((x) => ID_WORDS.has(x)));
  const nameLike = (w: string[], i: number) => i !== number && w.some((x) => NAME_WORDS.has(x) || FIRST_NAME_WORDS.has(x));
  const full = tokens.findIndex((w, i) => nameLike(w, i) && !w.some((x) => FIRST_NAME_WORDS.has(x)));
  const name = full >= 0 ? full : tokens.findIndex((w, i) => nameLike(w, i));
  // A row holding a number is data, even when a student is called "Student".
  const header = (name >= 0 || number >= 0) && !firstRow.some((cell) => parseDecimal(cell) !== null);
  return { name: name >= 0 ? name : Number(number === 0), number, header };
}

function normalizeName(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
}

export interface PastedMatch {
  student?: StudentRecord;
  /** Several students carry this name and no ID decides: the row is not imported. */
  ambiguous: boolean;
}

/** The student a pasted row means: by ID first, then by exact and then by normalised name; a name that several students share matches none. */
export function matchPastedStudent(students: readonly StudentRecord[], name: string, num?: string): PastedMatch {
  const id = num?.trim();
  if (id) {
    const byNumber = students.find((st) => st.studentNumber?.trim() === id);
    if (byNumber) return { student: byNumber, ambiguous: false };
  }
  const trimmed = name.trim().toLowerCase();
  const exact = students.filter((st) => st.studentName?.trim().toLowerCase() === trimmed);
  const hits = exact.length ? exact : students.filter((st) => st.studentName && normalizeName(st.studentName) === normalizeName(name));
  return hits.length === 1 ? { student: hits[0], ambiguous: false } : { ambiguous: hits.length > 1 };
}

/** How a row that names the same student as another row is imported: the last such row wins whole, the earlier ones are not imported (issue #483). */
export type DuplicateRole = 'wins' | 'superseded';

/** The duplicate role of every row that names a student another row names too. */
export function duplicateRoles(matched: readonly (StudentRecord | undefined)[]): Map<number, DuplicateRole> {
  const seen = new Map<string, number[]>();
  matched.forEach((st, i) => {
    if (st) seen.set(st.pseudonymHmac, [...(seen.get(st.pseudonymHmac) ?? []), i]);
  });
  const roles = new Map<number, DuplicateRole>();
  for (const rows of seen.values()) {
    if (rows.length < 2) continue;
    rows.forEach((row, i) => roles.set(row, i === rows.length - 1 ? 'wins' : 'superseded'));
  }
  return roles;
}

/** The scores a pasted row writes: valid values of the student's own exercises, never a score the MC check owns (#461). */
export function pastedValues(
  exercises: readonly Pick<ExerciseRecord, 'id' | 'maxPoints'>[],
  scores: readonly (number | null)[],
  own: ReadonlySet<string>,
  mcOwned: ReadonlySet<string>,
): Map<string, number> {
  const values = new Map<string, number>();
  exercises.forEach((ex, idx) => {
    const val = scores[idx];
    if (own.has(ex.id) && !mcOwned.has(ex.id) && typeof val === 'number' && !Number.isNaN(val) && val >= 0 && val <= ex.maxPoints) values.set(ex.id, val);
  });
  return values;
}
