import { describe, it, expect, vi } from 'vitest';
import type { StudentRecord } from '#lib/db/schema';

vi.mock('#lib/crypto/stickerKey', () => ({
  personalKey: vi.fn(async (raw: string) => `KEY${raw.length}`),
}));
vi.mock('#lib/services/pseudonymRekey', () => ({
  pseudonymFor: vi.fn(async (_examId: string, raw: string) => ({ pseudonymHmac: `keyed:${raw}`, pseudonymVersion: 2, pseudonymRaw: raw })),
}));
const artemis = vi.hoisted(() => ({ messages: [] as string[] }));
vi.mock('#lib/api/integrations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('#lib/api/integrations')>()),
  sendArtemisMessage: vi.fn(async (_t: unknown, _u: number, text: string) => {
    artemis.messages.push(text);
  }),
  sendResultMails: vi.fn(async () => ({ failed: [], unlinked: [], unclear: [] })),
  announceResultMails: vi.fn(async () => undefined),
}));

const { planImport, resolveImport, listedStudent, mergeStudents, duplicateCandidates, editWarnings, numberStudents, nextClassPosition, positionLabel, renumberStudents, moveStudent } = await import('#lib/students/classList');
const { mergeScannedStudent } = await import('#lib/scan/saveBooklet');
const { shareCode } = await import('#lib/sharing/sendRun');
const { createDelivery } = await import('#lib/sharing/delivery');
const { loadLocale, setLocale } = await import('#lib/i18n');

const student = (name: string, raw?: string, extra: Partial<StudentRecord> = {}): StudentRecord => ({
  examId: 'e1',
  pseudonymHmac: `h-${name}`,
  studentName: name,
  pseudonymRaw: raw,
  piiCt: new Uint8Array(0),
  piiIv: new Uint8Array(12),
  ...extra,
});

describe('class list import', () => {
  it('adds unknown names, updates changed addresses and leaves the rest', () => {
    const anna = student('Muster, Anna', 'Muster, Anna_6028356', { email: 'old@x.de', fromList: true, mebisId: '6028356' });
    const ben = student('Beispiel, Ben', 'Beispiel, Ben_7', { email: 'ben@x.de', fromList: true, mebisId: '7' });
    const plan = planImport(
      [anna, ben],
      [
        { name: 'Muster, Anna', id: '6028356', email: 'anna@x.de', source: 'mebis' },
        { name: 'Beispiel, Ben', id: '7', email: 'ben@x.de', source: 'mebis' },
        { name: 'Neu, Nora', id: null, email: null, source: 'list' },
      ]
    );
    expect(plan.add.map((c) => c.name)).toEqual(['Neu, Nora']);
    expect(plan.update).toEqual([{ student: anna, changes: { email: 'anna@x.de' } }]);
    expect(plan.unchanged).toBe(1);
  });

  it('adds the Artemis id to a student imported from Mebis instead of a second row', () => {
    const anna = student('Muster, Anna', 'Muster, Anna_6028356', { fromList: true, mebisId: '6028356' });
    const plan = planImport([anna], [{ name: 'Anna Muster', id: '4711', email: 'anna@tum.de', source: 'artemis' }]);
    expect(plan.add).toEqual([]);
    expect(plan.update).toEqual([{ student: anna, changes: { email: 'anna@tum.de', artemisId: '4711' } }]);
  });

  it('writes a same-name row only to the student the teacher picks (#468)', () => {
    const one = student('Muster, Max', 'Muster, Max_AAAAAA', { fromList: true });
    const two = { ...student('Muster, Max', 'Muster, Max_BBBBBB', { fromList: true }), pseudonymHmac: 'h-two' };
    const plan = planImport([one, two], [{ name: 'Max Muster', id: null, email: 'max@x.de', source: 'list' }]);
    expect(plan.update).toEqual([]);
    expect(plan.add).toEqual([]);
    expect(plan.ambiguous.map((a) => a.students)).toEqual([[one, two]]);
    expect(resolveImport(plan, ['h-two']).update).toEqual([{ student: two, changes: { email: 'max@x.de' } }]);
    const asNew = resolveImport(plan, [null]);
    expect(asNew.update).toEqual([]);
    expect(asNew.add.map((c) => c.email)).toEqual(['max@x.de']);
    expect(asNew.ambiguous).toEqual([]);
    // A student picked for two rows takes only the first; the other row becomes a new student.
    const rows = planImport([one], [{ name: 'Max Muster', id: null, email: 'a@x.de', source: 'list' }, { name: 'Max Muster', id: null, email: 'b@x.de', source: 'list' }]);
    const both = resolveImport(rows, [one.pseudonymHmac, one.pseudonymHmac]);
    expect(both.update).toEqual([{ student: one, changes: { email: 'a@x.de' } }]);
    expect(both.add.map((c) => c.email)).toEqual(['b@x.de']);
  });

  it('keeps a same-name row resolved as new in its place in the file (#468)', () => {
    // Regression: such rows were added after all other new rows, so the class numbers broke the file order.
    const row = (name: string) => ({ name, id: null, email: null, source: 'list' as const });
    const plan = planImport([student('Max Muster'), student('Max Muster')], [row('Anders, Anna'), row('Max Muster'), row('Zett, Zoe')]);
    expect(resolveImport(plan, [null]).add.map((c) => c.name)).toEqual(['Anders, Anna', 'Max Muster', 'Zett, Zoe']);
  });

  it('keys a listed student by the sticker payload a scan reads back', async () => {
    const withId = await listedStudent('e1', { name: 'Muster, Anna', id: '6028356', email: 'a@x.de', source: 'mebis' });
    expect(withId).toMatchObject({ pseudonymRaw: 'Muster, Anna_6028356', email: 'a@x.de', fromList: true, studentName: 'Muster, Anna', mebisId: '6028356' });
    const withoutId = await listedStudent('e1', { name: 'Neu, Nora', id: null, email: null, source: 'list' });
    expect(withoutId.pseudonymRaw).toMatch(/^Neu, Nora_[A-Z2-9]{6}$/);
  });

  it('gives two same-name students without an id their own pseudonym (#468)', async () => {
    const first = await listedStudent('e1', { name: 'Neu, Nora', id: null, email: null, source: 'list' });
    const second = await listedStudent('e1', { name: 'Neu, Nora', id: null, email: null, source: 'list' });
    expect(first.pseudonymHmac).not.toBe(second.pseudonymHmac);
  });
});

describe('class list order (issue #266)', () => {
  const names = (rows: { student: StudentRecord }[]) => rows.map((n) => n.student.studentName);

  it('numbers a list never ordered by surname, without changing any row', () => {
    const rows = [student('Zett, Anna'), student('Berg, Max'), student('Lena Adam')];
    expect(names(numberStudents(rows))).toEqual(['Lena Adam', 'Berg, Max', 'Zett, Anna']);
    expect(numberStudents(rows).map((n) => n.position)).toEqual([1, 2, 3]);
    expect(nextClassPosition(rows)).toBeUndefined();
    expect(nextClassPosition([])).toBe(1);
  });

  it('keeps stored numbers and appends unnumbered students after them', () => {
    const rows = [student('Berg, Max', undefined, { classPosition: 2 }), student('Adam, Lena'), student('Zett, Anna', undefined, { classPosition: 1 })];
    expect(numberStudents(rows).map((n) => [n.student.studentName, n.position])).toEqual([['Zett, Anna', 1], ['Berg, Max', 2], ['Adam, Lena', 3]]);
    expect(nextClassPosition(rows)).toBe(3);
  });

  it('renumbers by last or first name and returns only rows that change', () => {
    const rows = [student('Berg, Anna', undefined, { classPosition: 1 }), student('Adam, Max', undefined, { classPosition: 2 })];
    expect(renumberStudents(rows, 'lastName').map((st) => [st.studentName, st.classPosition])).toEqual([['Adam, Max', 1], ['Berg, Anna', 2]]);
    expect(renumberStudents(rows, 'firstName')).toEqual([]);
  });

  it('moves a student by swapping numbers with its neighbour, storing the name order first', () => {
    const rows = [student('Berg, Max'), student('Adam, Lena'), student('Zett, Anna')];
    const saved = moveStudent(rows, 'h-Zett, Anna', 'up');
    expect(saved.map((st) => [st.studentName, st.classPosition])).toEqual([['Adam, Lena', 1], ['Berg, Max', 3], ['Zett, Anna', 2]]);
    expect(moveStudent(rows, 'h-Adam, Lena', 'up')).toEqual([]);
  });

  it('pads numbers to the width of the highest one', () => {
    expect(positionLabel(7, 25)).toBe('07');
    expect(positionLabel(7, 9)).toBe('7');
  });

  it('keeps a time extension of either row when merging (issue #265)', () => {
    const plan = mergeStudents(student('Berg, Max', 'Berg, Max_1'), student('Max Berg', undefined, { fromList: true, timeExtension: { value: 25, unit: '%' } }), () => false);
    expect('merged' in plan && plan.merged.timeExtension).toEqual({ value: 25, unit: '%' });
  });

  it('survives a merge and a scan of the same student', () => {
    const plan = mergeStudents(student('Berg, Max', 'Berg, Max_1', { classPosition: 4 }), student('Max Berg', undefined, { classPosition: 2, fromList: true }), () => false);
    expect('merged' in plan && plan.merged.classPosition).toBe(2);
    expect(mergeScannedStudent(student('Berg, Max', undefined, { classPosition: 3 }), student('Berg, Max')).classPosition).toBe(3);
  });
});

describe('merging duplicates', () => {
  // The user's case: stickers printed without an LMS id, the list imported afterwards, then the scan.
  const scanned = student('Muster, Anna', 'Muster, Anna_K7Q2XZ');
  const listed = student('Anna Muster', 'Muster, Anna_6028356', { fromList: true, mebisId: '6028356', email: 'anna@x.de' });
  const has = (st: StudentRecord) => st === scanned;

  it('keeps the scanned row and its sticker, and takes id and address from the list row', () => {
    const plan = mergeStudents(listed, scanned, has);
    if ('refused' in plan) throw new Error('refused');
    expect(plan.keep).toBe(scanned);
    expect(plan.drop).toBe(listed);
    expect(plan.merged).toMatchObject({ pseudonymHmac: scanned.pseudonymHmac, pseudonymRaw: 'Muster, Anna_K7Q2XZ', mebisId: '6028356', email: 'anna@x.de', fromList: true });
    expect(plan.choices).toEqual([{ field: 'studentName', keepValue: 'Muster, Anna', otherValue: 'Anna Muster', equivalent: true }]);
    expect(plan.filled).toEqual(['mebisId', 'email']);
  });

  it('gives a Mebis row and an Artemis row of one student both ids, and reports conflicting values', () => {
    const mebis = student('Muster, Anna', 'Muster, Anna_6028356', { fromList: true, mebisId: '6028356', email: 'a@schule.de' });
    const artemis = student('Anna Muster', 'Muster, Anna_4711', { fromList: true, artemisId: '4711', email: 'a@tum.de' });
    const plan = mergeStudents(mebis, artemis, () => false);
    if ('refused' in plan) throw new Error('refused');
    expect(plan.merged).toMatchObject({ mebisId: '6028356', artemisId: '4711' });
    expect(plan.choices).toEqual([
      { field: 'studentName', keepValue: 'Muster, Anna', otherValue: 'Anna Muster', equivalent: true },
      { field: 'email', keepValue: 'a@schule.de', otherValue: 'a@tum.de', equivalent: false },
    ]);
  });

  it('refuses two scanned rows', () => {
    expect(mergeStudents(scanned, listed, () => true)).toEqual({ refused: 'lms.students.merge.bothScanned' });
  });

  it('suggests pairs with the same name', () => {
    const other = student('Beispiel, Ben', 'Beispiel, Ben_7');
    expect(duplicateCandidates([scanned, other, listed], has)).toEqual([[scanned, listed]]);
  });
});

describe('bulk edit warnings', () => {
  it('warn about side effects and block only an empty name', () => {
    const scanned = student('Muster, Anna', 'Muster, Anna_1', { mebisId: '1', email: 'a@x.de' });
    const ben = student('Beispiel, Ben', 'Beispiel, Ben_2', { mebisId: '2' });
    const after = [{ ...scanned, studentName: 'Muster, Anne', mebisId: '2', email: undefined }];
    const keys = editWarnings([scanned], after, [after[0], ben], (st) => st.pseudonymHmac === scanned.pseudonymHmac).map((n) => n.key);
    const filledNumber = mergeStudents(student('X, Y', 'X, Y_1', { studentNumber: '17' }), student('X, Y', 'X, Y_2', { fromList: true }), () => false);
    if (!('refused' in filledNumber)) expect(filledNumber.merged.studentNumber).toBe('17');
    expect(keys).toEqual([
      'lms.students.edit.warn.renamedScanned',
      'lms.students.edit.warn.idChanged',
      'lms.students.edit.warn.duplicateId',
      'lms.students.edit.warn.emailRemoved',
    ]);
    // A single-row edit gets the same warnings (one dialog for one or many rows).
    const single = editWarnings([scanned], [{ ...scanned, studentName: 'Muster, Annika' }], [scanned], () => true);
    expect(single.map((n) => n.key)).toEqual(['lms.students.edit.warn.renamedScanned']);
    const empty = editWarnings([ben], [{ ...ben, studentName: ' ' }], [ben], () => false);
    expect(empty).toEqual([{ key: 'lms.students.edit.warn.emptyName', name: 'Beispiel, Ben', blocking: true }]);
  });
});

describe('share codes', () => {
  // Regression: the code factor made a fresh code, so its slips could not replace a lost sticker key.
  it('reuse the personal key of the sticker for the code factor', async () => {
    expect(await shareCode('code', 'Muster, Anna_1')).toBe('KEY14');
    expect(await shareCode('sticker', 'Muster, Anna_1')).toBe('KEY14');
    expect(await shareCode('code', null)).toMatch(/^[A-Z2-9]{8}$/);
    expect(await shareCode('sticker', null)).toBeNull();
    expect(await shareCode('none', 'Muster, Anna_1')).toBeNull();
  });
});

describe('Artemis messages', () => {
  it('use the chosen language whatever the UI shows, and carry the key only when asked', async () => {
    await setLocale('en');
    await loadLocale('de');
    const delivery = createDelivery('artemis', {
      owner: { kind: 'exam', examId: 'exam-1' },
      title: 'Analysis',
      files: {},
      language: 'de',
      artemis: { host: 'artemis.example', courseId: 1, jwt: 't', mode: 'link' },
    });
    const anna = student('Muster, Anna', 'Muster, Anna_6028356', { artemisId: '6028356' });
    const until = new Date('2026-12-01T00:00:00Z');
    await delivery.deliverLink(anna, 'k'.repeat(64), 'Anna', 'https://x/result#a.b', null, until);
    await delivery.deliverLink(anna, 'k'.repeat(64), 'Anna', 'https://x/result#a.b', 'ABCD2345', until);
    expect(artemis.messages[0]).toContain('Deine korrigierte Prüfung');
    expect(artemis.messages[0]).not.toContain('ABCD');
    expect(artemis.messages[1]).toContain('ABCD-2345');
  });
});

describe('e-mail progress', () => {
  // Sending a class takes a while: the dialog shows "x of y sent" per batch of 20.
  it('reports the mails sent after each batch', async () => {
    const delivery = createDelivery('email', { owner: { kind: 'exam', examId: 'exam-1' }, title: 'Analysis', files: {}, language: 'de' });
    for (let i = 0; i < 45; i++) await delivery.deliverLink(student(`S${i}`, undefined, { email: `s${i}@x.de` }), 'k'.repeat(64), `S${i}`, 'https://x/result#a.b', null, new Date());
    const seen: [number, number][] = [];
    expect(await delivery.finish((done, total) => seen.push([done, total]))).toEqual([]);
    expect(seen).toEqual([[0, 45], [20, 45], [40, 45], [45, 45]]);
  });
});
