// Create the demo exams (course, layout template, students from the course) and create the print files of the scanned ones (blank PDF + OMR template).
import fs from 'node:fs';
import path from 'node:path';
import { open, login, BASE, STATE, readState, writeState } from './lib.mjs';

const EXAMS = JSON.parse(fs.readFileSync(new URL('./data/exams.json', import.meta.url), 'utf8'));
const ids = readState('exams.json', {});
const COURSES = readState('courses.json', {});
const done = readState('progress.json', {});
const { ctx, page } = await open({ profile: 'berger' });
await login(page, 'berger');

async function addFree(search, name, variant) {
  await search.fill(variant ? `${variant}` : name);
  await page.waitForTimeout(600);
  const boxes = page.getByRole('checkbox', { name: /Zur Prüfung hinzufügen/ });
  await boxes.first().check();
}

async function addMc(search, n) {
  await search.fill(n);
  await page.waitForTimeout(600);
  await page.getByRole('checkbox', { name: /MC-Sammelbereich/ }).first().check();
}

async function createExam(e) {
  if (ids[e.key]) return;
  await page.goto(BASE + '/exam/new');
  await page.waitForTimeout(3000);
  // The course comes first and fills subject, grade and class (issue #374); the title is generated from the details.
  const d = page.getByRole('dialog').last();
  await d.getByLabel(/^Kurs/).selectOption(COURSES[e.key]);
  await page.waitForTimeout(800);
  await d.getByLabel(/^Testart/).fill(e.testart);
  await d.getByLabel(/^Nr\./).fill(e.nr);
  await d.getByLabel(/^Lehrernachname/).fill('Berger');
  await d.getByLabel(/^Datum/).fill(e.datum);
  await d.getByLabel(/^Arbeitszeit/).fill(String(e.minutes));
  if (e.topic) await d.getByLabel(/^Thema/).fill(e.topic);
  // The class field keeps its default "a" beside a course; give it the course's letter (10b → b).
  const letter = /^\d+([a-z])$/.exec(e.key)?.[1];
  const pen = d.getByRole('button', { name: /^Klasse ändern/ });
  if (letter && (await pen.count())) {
    await pen.click();
    await d.getByLabel(/^Klasse$/).fill(letter);
  }
  // Current UI: "Neue Prüfung" saves the exam and opens the library picker on the exam page.
  await page.getByRole('button', { name: /Prüfung anlegen und Aufgaben wählen/ }).click();
  await page.waitForURL((u) => /\/exam\/[^/]+\/content$/.test(u.pathname), { timeout: 60000 });
  ids[e.key] = page.url().split('/exam/')[1].split(/[/?]/)[0];
  const search = page.getByRole('textbox', { name: /Aufgabenbibliothek nach Name/ });
  for (const [name, variant] of e.free) {
    await addFree(search, name, variant); // NOSONAR: UI steps run in order in one browser
  }
  await search.fill('');
  if (e.mc.length) {
    await page.getByRole('button', { name: /MC-Gruppen/ }).click();
    for (const n of e.mc) {
      await addMc(search, n); // NOSONAR: UI steps run in order in one browser
    }
    await page.getByLabel(/Titel der MC-Gruppe/).fill('Grundwissen');
    await page.getByRole('button', { name: /MC-Gruppe zur Prüfung hinzufügen/ }).click();
    await search.fill('');
  }
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: /Verknüpfte Aufgaben übernehmen/ }).click();
  await page.waitForTimeout(2500);
  writeState('exams.json', ids);
  console.log('exam', e.key, ids[e.key]);
  await page.waitForTimeout(2000);
}

/** Layout step: the template (`layout` in data/exams.json) and, for stickers, one sticker per exam as the synthetic scans carry. */
async function applyLayout(e) {
  if (done[`layout-${e.key}`]) return;
  await page.goto(`${BASE}/exam/${ids[e.key]}/layout`);
  await page.waitForTimeout(4000);
  await page.getByText(e.layout, { exact: true }).click();
  await page.waitForTimeout(1500);
  const keep = page.getByRole('dialog').getByRole('button', { name: /behalten/ });
  if (await keep.count()) await keep.first().click();
  if (e.scan) await page.getByText('Einer pro Prüfung', { exact: true }).click();
  await page.waitForTimeout(2500);
  done[`layout-${e.key}`] = true;
  writeState('progress.json', done);
}

/** Students step: take every student over from the linked course (the dialog opens by itself on an empty list). */
async function takeOverStudents(e) {
  if (done[`students-${e.key}`]) return;
  await page.goto(`${BASE}/exam/${ids[e.key]}/students`);
  const d = page.getByRole('dialog').filter({ hasText: /Schüler:innen aus/ });
  await d.waitFor({ timeout: 30000 });
  await d.getByRole('button', { name: /^Übernehmen$/ }).click();
  await d.waitFor({ state: 'hidden', timeout: 30000 });
  await page.waitForTimeout(2000);
  done[`students-${e.key}`] = true;
  writeState('progress.json', done);
}

/** Print step: "Create print files" typesets the exam and saves the scan template; the task sheet is the blank the synthetic scans start from. */
async function compileExam(e) {
  const pdf = path.join(STATE, `exam-${e.key}.pdf`);
  if (fs.existsSync(pdf)) return;
  await page.goto(`${BASE}/exam/${ids[e.key]}/print`);
  await page.waitForTimeout(5000);
  await page.getByRole('button', { name: /Druckdateien erstellen/ }).click();
  const dl = page.getByRole('button', { name: 'PDF herunterladen' }).first();
  await page.waitForFunction((el) => el && !el.disabled, await dl.elementHandle(), { timeout: 600000 });
  await page.waitForTimeout(3000);
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120000 }), dl.click()]);
  await download.saveAs(pdf);
  // Ticking "printed" pins the answer-sheet layout (issue #239), as after a real print run.
  const printed = page.getByLabel('gedruckt').first();
  if (await printed.isEnabled()) await printed.check();
  await page.waitForTimeout(2000);
  console.log('compiled', e.key);
}

for (const e of EXAMS) {
  await createExam(e); // NOSONAR: UI steps run in order in one browser
  await applyLayout(e); // NOSONAR: UI steps run in order in one browser
  await takeOverStudents(e); // NOSONAR: UI steps run in order in one browser
}

for (const e of EXAMS.filter((x) => x.scan)) {
  await compileExam(e); // NOSONAR: UI steps run in order in one browser
}
await ctx.close();
