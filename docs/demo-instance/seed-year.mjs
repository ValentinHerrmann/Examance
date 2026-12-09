// A believable first term for 10b (0.10.1 grade table): each student's grades follow their Kurzarbeit result with a personal trend, dated across the term, so the cell fill reads as a development graph.
// Runs after seed-grades.mjs; writes through the app's own repositories in the page (the item dialog cannot change dates yet).
import { open, login, BASE, readState, writeState } from './lib.mjs';

const COURSES = readState('courses.json', {});
const done = readState('progress.json', {});

// Item title → [new title, date, position in the term (0 = first)].
const PLAN = {
  Abfrage: ['Abfrage Zahlensysteme', '2026-09-29', 0],
  'Praktische Arbeit': ['Praktische Arbeit: Tabellenkalkulation', '2026-11-04', 2],
  'Schulaufgabe 1': ['Schulaufgabe 1', '2026-11-18', 3],
  'Abfrage / Rechenschaftsablage': ['Abfrage Datenbanken', '2026-12-02', 4],
};
const EXAM_POS = 1;

if (!done['year-10b']) {
const { ctx, page } = await open({ profile: 'berger' });
await login(page, 'berger');
await page.goto(`${BASE}/courses/${COURSES['10b']}/grades`);
await page.waitForTimeout(6000);

// The Kurzarbeit grade of each row, read from the table (exam grades are computed, not stored as entries).
const examByName = await page.locator('main tbody tr').evaluateAll((rows) =>
  Object.fromEntries(rows.map((r) => [...r.querySelectorAll('th,td')].map((c) => c.innerText.trim())).filter((c) => /^\d/.test(c[1] ?? '')).map((c) => [c[0], c[1]])));

const result = await page.evaluate(async ({ cid, plan, examByName, examPos }) => { // NOSONAR: a linear list of UI steps
  const { sessionStore } = await import('/src/lib/stores/session.ts'); // NOSONAR: runs in the browser, a URL path on the Vite dev server
  const { gradeItemRepository, gradeEntryRepository } = await import('/src/lib/repositories/gradebookRepository.ts'); // NOSONAR: as above
  const { rosterStudentRepository, enrolmentRepository } = await import('/src/lib/repositories/rosterRepository.ts'); // NOSONAR: as above
  let key = null;
  sessionStore.subscribe((v) => { key = v.sessionKey; })();
  const items = await gradeItemRepository.getByCourse(cid, key);
  const entries = await gradeEntryRepository.getByCourse(cid, key);
  const members = new Set((await enrolmentRepository.getAll(key)).filter((e) => e.courseId === cid && !e.leftOn).map((e) => e.studentId));
  const students = (await rosterStudentRepository.getAll(key)).filter((s) => members.has(s.id));
  const strip = ({ payloadCt, payloadIv, updatedAt, ...rest }) => rest;
  const hash = (s) => [...s].reduce((h, c) => (h * 31 + c.codePointAt(0)) >>> 0, 7);
  let written = 0;
  for (const item of items) {
    const p = plan[item.title];
    if (!p) continue;
    const [title, date, pos] = p;
    await gradeItemRepository.save(strip({ ...item, title, date }), key); // NOSONAR: UI steps run in order in one browser
    for (const s of students) {
      const exam = examByName[s.studentName];
      const sign = { '+': -0.3, '-': 0.3 }[exam?.slice(-1)] ?? 0;
      const base = exam ? Number.parseInt(exam, 10) + sign : 3;
      const h = hash(s.id);
      // A personal trend from −0.35 to +0.35 grades per test (most students improve a little), plus a little noise.
      const trend = ((h % 15) - 9) / 20;
      const noise = (((h >> 4) + pos * 7) % 5 - 2) / 6;
      const x = Math.min(6, Math.max(1, base + trend * (pos - examPos) + noise));
      const value = Math.round(x);
      let tendency;
      if (x - value < -0.2) tendency = '+';
      else if (x - value > 0.2) tendency = '-';
      const old = entries.find((e) => e.itemId === item.id && e.studentId === s.id);
      // The latest Abfrage is still in progress: three students have not been asked yet.
      if (pos === 4 && h % 9 === 0) continue;
      const entry = { ...(old ? strip(old) : { id: crypto.randomUUID(), itemId: item.id, studentId: s.id }), value, tendency, note: old?.note };
      if (!tendency) delete entry.tendency;
      await gradeEntryRepository.save(entry, key); // NOSONAR: UI steps run in order in one browser
      written++;
    }
  }
  return { written, students: students.length, matched: students.filter((s) => examByName[s.studentName]).length };
}, { cid: COURSES['10b'], plan: PLAN, examByName, examPos: EXAM_POS });
console.log('10b year:', result);
await ctx.close();
done['year-10b'] = true;
writeState('progress.json', done);
}

// The 9c seating plan sits in a named room of the library (0.10.1 rooms): a room with the plan's tables, which the seating editor links on opening.
if (!done['room-9c']) {
  const { ctx: c2, page: p2 } = await open({ profile: 'berger' });
  await login(p2, 'berger');
  await p2.goto(`${BASE}/courses/${COURSES['9c']}/participation`);
  await p2.waitForTimeout(6000);
  const plan = await p2.evaluate(async (cid) => {
    const { sessionStore } = await import('/src/lib/stores/session.ts'); // NOSONAR: runs in the browser, a URL path on the Vite dev server
    const { courseRepository } = await import('/src/lib/repositories/rosterRepository.ts'); // NOSONAR: as above
    let key = null;
    sessionStore.subscribe((v) => { key = v.sessionKey; })();
    const course = (await courseRepository.getAll(key)).find((x) => x.id === cid);
    const p = course.seatingPlans.find((x) => x.id === course.activeSeatingPlanId) ?? course.seatingPlans[0];
    return { cols: p.cols, rows: p.rows, front: p.front, cells: p.cells, roomId: p.roomId };
  }, COURSES['9c']);
  if (!plan.roomId) {
    const id = crypto.randomUUID();
    const r = await p2.request.put(`${BASE}/api/v1/rooms/${id}`, { data: { id, name: 'Informatikraum 204', cols: plan.cols, rows: plan.rows, front: plan.front, cells: plan.cells } });
    if (!r.ok()) throw new Error(`room: ${r.status()} ${await r.text()}`);
    // Opening the editor links the plan to the room with the same tables and saves.
    await p2.getByRole('button', { name: 'Sitzpläne', exact: true }).first().click();
    await p2.waitForTimeout(4000);
    await p2.keyboard.press('Escape');
    await p2.waitForTimeout(1500);
  }
  await c2.close();
  done['room-9c'] = true;
  writeState('progress.json', done);
}
