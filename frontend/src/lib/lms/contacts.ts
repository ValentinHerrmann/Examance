/** Class lists from an LMS or a pasted list, and matching them to an exam's students (issue #209, docs/dev/result_sharing.md). Every source becomes `Contact[]`: stickers print from it, the e-mail channel saves addresses from it. */

import type { StudentRecord } from '#lib/db/schema';
import { parseRosterLines } from '#lib/utils/rosterLines';
import { artemisIdOf, formatStudentName, mebisIdOf, mebisStickerId, normalizeLmsId, stickerLmsId } from '#lib/utils/studentQr';
import { compareText } from '#lib/utils/listSort';

export interface Contact {
  /** As the source writes it: "Lastname, Firstname" or "Firstname Lastname". */
  name: string;
  /** Sticker id: the Mebis participant or Artemis user id, or a pasted one. */
  id: string | null;
  email: string | null;
  /** Where the id comes from: it is stored as the Mebis or Artemis id; a plain list's id only goes into the sticker. */
  source: ContactSource;
  /** The Artemis username (issue #387), stored on course students for team files; never compared with the numeric id. */
  login?: string | null;
}

export type ContactSource = 'mebis' | 'artemis' | 'list';

/** One `@`, a dotted domain, no whitespace; checked without a regex, which would backtrack super-linearly on long input. */
export function isEmail(value: string | null | undefined): value is string {
  const text = (value ?? '').trim();
  const at = text.indexOf('@');
  if (at < 1 || at !== text.lastIndexOf('@') || /\s/.test(text)) return false;
  const domain = text.slice(at + 1);
  const dot = domain.lastIndexOf('.');
  return dot > 0 && dot < domain.length - 1;
}

/** A pasted list, one student per line: the name, then optionally an id and an e-mail address, split on tab or `;` (so "Lastname, Firstname" stays whole); a cell with an `@` is the address. */
export function contactsFromLines(text: string): Contact[] {
  return parseRosterLines(text, /[\t;]/).flatMap(([name, ...rest]) => {
    if (!name) return [];
    const email = rest.find(isEmail) ?? null;
    const id = rest.find((cell) => cell && cell !== email) ?? null;
    return [{ name, id, email, source: 'list' as const }];
  });
}

/** One cell starting at *start*: its value, where the next cell starts, and whether a line ends after it. Quoted cells may hold separators, line breaks and doubled quotes. */
function readCell(text: string, start: number, sep: string): { value: string; next: number; lineEnd: boolean } {
  let value = '';
  let i = start;
  if (text[i] === '"') {
    i++;
    while (i < text.length && !(text[i] === '"' && text[i + 1] !== '"')) {
      value += text[i];
      i += text[i] === '"' ? 2 : 1;
    }
    i++;
  }
  while (i < text.length && text[i] !== sep && text[i] !== '\n' && text[i] !== '\r') value += text[i++];
  const lineEnd = i >= text.length || text[i] !== sep;
  const next = text[i] === '\r' && text[i + 1] === '\n' ? i + 2 : i + 1;
  return { value: value.trim(), next, lineEnd };
}

/** The cells of a CSV text: quoted fields with doubled quotes, `,` or `;` as separator (whichever the header line uses more) unless *separator* is given (a tab for pasted spreadsheet cells). */
export function parseCsv(text: string, separator?: string): string[][] {
  const clean = text.replace(/^\uFEFF/, '');
  const header = clean.split(/\r?\n/, 1)[0] ?? '';
  const sep = separator ?? ((header.match(/;/g)?.length ?? 0) > (header.match(/,/g)?.length ?? 0) ? ';' : ',');
  const rows: string[][] = [];
  let row: string[] = [];
  let i = 0;
  while (i < clean.length) {
    const cell = readCell(clean, i, sep);
    row.push(cell.value);
    i = cell.next;
    if (cell.lineEnd) {
      if (row.some(Boolean)) rows.push(row);
      row = [];
    }
  }
  if (row.some(Boolean)) rows.push(row);
  return rows;
}

const column = (header: string[], pattern: RegExp) => header.findIndex((h) => pattern.test(h.trim()));

/** A Mebis (Moodle) export: the assignment's grading worksheet ("Bewertungstabelle", ids like `Teilnehmer/in6028356`, as DiRueLei reads it) or a participant list with first and last name columns. Returns null when *text* is neither. */
export function contactsFromMebisCsv(text: string): Contact[] | null {
  const [header, ...rows] = parseCsv(text);
  if (!header) return null;
  const idCol = column(header, /^(id|identifier|kennung|teilnehmer\/?in|participant)$/i);
  const fullCol = column(header, /^(vollständiger name|full name|name)$/i);
  const firstCol = column(header, /^(vorname|first ?name)$/i);
  const lastCol = column(header, /^(nachname|last ?name|surname)$/i);
  const mailCol = column(header, /e-?mail/i);
  if (fullCol < 0 && (firstCol < 0 || lastCol < 0)) return null;
  return rows.flatMap((row) => {
    const name = fullCol >= 0 ? row[fullCol] : formatStudentName(`${row[lastCol] ?? ''}, ${row[firstCol] ?? ''}`);
    if (!name) return [];
    const email = mailCol >= 0 && isEmail(row[mailCol]) ? row[mailCol].trim() : null;
    return [{ name, id: idCol >= 0 ? normalizeLmsId(row[idCol]) : null, email, source: 'mebis' as const }];
  });
}

/** Order-free form of a name, so "Muster, Max" meets "Max Muster". */
export function nameKey(name: string | null | undefined): string {
  return (name ?? '')
    .toLocaleLowerCase('de')
    .normalize('NFC')
    .split(/[\s,]+/)
    .filter(Boolean)
    .sort(compareText)
    .join(' ');
}

export interface ContactMatch {
  student: StudentRecord;
  contact: Contact;
}

/** A student's id in the contact's source: Mebis and Artemis ids are compared only with their own kind (a DiRueLei sticker's prefixed id is a Mebis one); a plain list's id with the sticker's. */
export function studentIdFor(source: ContactSource, student: StudentRecord): string | null {
  if (source === 'mebis') return mebisIdOf(student) ?? mebisStickerId(student);
  if (source === 'artemis') return artemisIdOf(student);
  return stickerLmsId(student);
}

/** Two list rows with the same key are the same person listed twice. */
export const contactIdKey = (source: ContactSource, id: string) => `${source}:${normalizeLmsId(id) ?? id}`;

/** Contacts by source and id; a repeated id is the same person listed twice, so the first row counts and later ones leave `left`. */
function contactsById(contacts: readonly Contact[], left: Set<Contact>): Map<string, Contact> {
  const byId = new Map<string, Contact>();
  for (const c of contacts) {
    if (!c.id) continue;
    const k = contactIdKey(c.source, c.id);
    if (byId.has(k)) left.delete(c);
    else byId.set(k, c);
  }
  return byId;
}

/** First pass of `matchContacts`: pairs each student with a still-unused contact carrying one of the student's ids; the rest stay `pending`. */
function matchById(
  students: readonly StudentRecord[],
  byId: Map<string, Contact>,
  left: Set<Contact>
): { matches: ContactMatch[]; pending: StudentRecord[] } {
  const matches: ContactMatch[] = [];
  const pending: StudentRecord[] = [];
  for (const student of students) {
    const contact = (['mebis', 'artemis', 'list'] as const)
      .map((source) => {
        const id = studentIdFor(source, student);
        return id ? byId.get(contactIdKey(source, id)) : undefined;
      })
      .find((c) => c !== undefined && left.has(c));
    if (contact) {
      matches.push({ student, contact });
      left.delete(contact);
    } else pending.push(student);
  }
  return { matches, pending };
}

/** A list row whose name fits several students, or a name listed more often than students carry it: the teacher picks (#468). */
export interface AmbiguousContact {
  contact: Contact;
  /** The students with the contact's name, in list order. */
  students: StudentRecord[];
}

/** Pairs students with contacts: by the id of the contact's source first, then by name where one student and one row share it; a repeated id counts once. Any other mix of a name goes to `ambiguous` (never silently to the first student, never also to `unmatchedContacts`). */
export function matchContacts(
  students: readonly StudentRecord[],
  contacts: readonly Contact[]
): { matches: ContactMatch[]; ambiguous: AmbiguousContact[]; unmatchedStudents: StudentRecord[]; unmatchedContacts: Contact[] } {
  const left = new Set(contacts);
  const { matches, pending } = matchById(students, contactsById(contacts, left), left);
  const named = new Map<string, StudentRecord[]>();
  for (const student of pending) {
    const key = nameKey(student.studentName);
    if (key) named.set(key, [...(named.get(key) ?? []), student]);
  }
  const rows = new Map<string, Contact[]>();
  for (const c of left) {
    const key = nameKey(c.name);
    if (named.has(key)) rows.set(key, [...(rows.get(key) ?? []), c]);
  }
  const ambiguous: AmbiguousContact[] = [];
  const byName = new Set<StudentRecord>();
  for (const [key, same] of rows) {
    const candidates = named.get(key) ?? [];
    for (const contact of same) left.delete(contact);
    if (candidates.length === 1 && same.length === 1) {
      matches.push({ student: candidates[0], contact: same[0] });
      byName.add(candidates[0]);
    } else ambiguous.push(...same.map((contact) => ({ contact, students: candidates })));
  }
  const unmatchedStudents = pending.filter((s) => !byName.has(s));
  return { matches, ambiguous, unmatchedStudents, unmatchedContacts: [...left] };
}
