// Grade import from lists (issue #375): parsing free text, tables and Mebis worksheets, matching rows to students, planning cells.
import { describe, expect, it } from 'vitest';
import type { CourseMember } from '../src/lib/courses/courseRoster';
import type { GradeEntryRecord, GradeItemRecord } from '../src/lib/db/schema';
import { marksToWrite, matchRows, parseGradeTable, planColumn } from '../src/lib/gradebook/gradeImport';
import { schemeFromTemplate } from '../src/lib/gradebook/schemes';

const sek1 = schemeFromTemplate('bavaria_sek1', (k) => k);
const symbols = { symbols: sek1.symbols.map((s) => s.symbol), maxNumber: 15 };
const member = (id: string, name: string, position?: number): CourseMember => ({
  student: { id, studentName: name },
  enrolment: { id: `e-${id}`, courseId: 'c', studentId: id, classPosition: position },
});
const members = [member('a', 'Muster, Max', 1), member('b', 'Berg, Anna', 2), member('c', 'Kim Lee', 3), member('d', 'Lee Kim', 4)];
const item: GradeItemRecord = { id: 'i', courseId: 'c', type: 'oral', title: 'Abfrage', weight: 1 };

describe('parseGradeTable', () => {
  it('reads free text with a comma in the name, a tendency and a class number', () => {
    const t = parseGradeTable('Muster, Max 2-\n2 Berg Anna 1 3\n', symbols);
    expect(t.columns).toEqual(['', '']);
    expect(t.rows[0]).toMatchObject({ name: 'Muster, Max', cells: ['2-', ''] });
    expect(t.rows[1]).toMatchObject({ name: 'Berg Anna', number: 2, cells: ['1', '3'] });
  });

  it('reads a CSV with a header, a number column and a note column', () => {
    const t = parseGradeTable('Nr.;Name;Referat;Bemerkung;E-Mail\n1;Muster, Max;2;gut vorbereitet;max@schule.de\n2;Berg, Anna;1-;;anna@schule.de', symbols);
    expect(t.columns).toEqual(['Referat']);
    expect(t.rows[0]).toMatchObject({ number: 1, name: 'Muster, Max', cells: ['2'], notes: ['gut vorbereitet'] });
    expect(t.rows[1]).toMatchObject({ cells: ['1-'], notes: [''] });
  });

  it('reads the grade of a Mebis grading worksheet and skips its other columns', () => {
    const csv = 'Identifier,"Vollständiger Name",E-Mail-Adresse,Status,Bewertung,"Bestmögliche Bewertung","Feedback als Kommentar"\nTeilnehmer/in6028356,"Max Muster",max@schule.de,"Keine Abgabe","2,00","6,00","Gut"';
    const t = parseGradeTable(csv, symbols);
    expect(t.columns).toEqual(['Bewertung']);
    expect(t.rows[0]).toMatchObject({ name: 'Max Muster', cells: ['2,00'], notes: ['Gut'] });
  });

  it('splits a headerless tab table', () => {
    const t = parseGradeTable('Muster, Max\t2\t3\nBerg, Anna\t1', symbols);
    expect(t.rows.map((r) => r.cells)).toEqual([['2', '3'], ['1', '']]);
  });
});

describe('matchRows', () => {
  it('matches by order-free name (a given number must agree), and leaves ambiguous or double claims open', () => {
    const rows = parseGradeTable('Max Muster 2\n2 Wrong Name 3\nUnknown Person 1\nKim Lee 4', symbols).rows;
    const m = matchRows(rows, members);
    expect(m.map((x) => x.studentId)).toEqual(['a', null, null, null]);
    expect(m[3].candidates).toEqual(['c', 'd']);
    const picked = matchRows(rows, members, new Map([[3, 'c'], [4, null]]));
    expect(picked.map((x) => x.studentId)).toEqual(['a', null, 'c', null]);
  });

  it('drops a hand pick of a student another row already holds (#467)', () => {
    // Regression: two rows could be picked for one student, and the later row overwrote the earlier one's grade.
    const rows = parseGradeTable('Max Muster 2\nUnknown Person 3\nOther Person 4\nThird Person 5', symbols).rows;
    const picked = matchRows(rows, members, new Map([[2, 'a'], [3, 'b'], [4, 'b']]));
    expect(picked.map((x) => x.studentId)).toEqual(['a', null, 'b', null]);
  });

  it('uses the number to tell same-named students apart, but never over a different name', () => {
    const rows = parseGradeTable('3 Kim Lee 2\n4 Kim Lee 3\n1 Berg Anna 1', symbols).rows;
    expect(matchRows(rows, members).map((x) => x.studentId)).toEqual(['c', 'd', null]);
  });
});

describe('planColumn', () => {
  it('sorts cells into new, same, conflict and invalid and writes conflicts only when asked', () => {
    const table = parseGradeTable('Muster, Max 2\nBerg, Anna 3\nKim Lee x', symbols);
    const entries: GradeEntryRecord[] = [{ id: 'e1', itemId: 'i', studentId: 'b', value: 2 }];
    const matches = matchRows(table.rows, members, new Map([[3, 'c']]));
    const cells = planColumn(table, 0, matches, item, sek1, entries);
    expect(cells.map((c) => c.status)).toEqual(['new', 'conflict', 'empty']);
    expect(marksToWrite(cells, false).map((m) => m.studentId)).toEqual(['a']);
    expect(marksToWrite(cells, true).map((m) => m.studentId)).toEqual(['a', 'b']);
  });

  it('reports a cell that does not fit the course scale', () => {
    const table = parseGradeTable('Name;Abfrage\nMuster, Max;12', symbols);
    const cells = planColumn(table, 0, matchRows(table.rows, members), item, sek1, []);
    expect(cells[0].status).toBe('invalid');
  });
});

describe('raw points', () => {
  it('reads points above 15 when the target item counts raw points', () => {
    const csv = 'Vollständiger Name;Bewertung\nMax Muster;17\nAnna Berg;18,5';
    expect(parseGradeTable(csv, { symbols: [], maxNumber: 15 }).columns).toEqual([]);
    expect(parseGradeTable(csv, { symbols: [], maxNumber: 20 }).rows.map((r) => r.cells[0])).toEqual(['17', '18,5']);
    expect(parseGradeTable('Anna Müller 17', { symbols: [], maxNumber: 20 }).rows[0]).toMatchObject({ name: 'Anna Müller', cells: ['17'] });
  });
});
