// Seed what the other steps leave out: last year's paper-graded exam of 9b (course then archived), deleted with its personal statistics kept
// (issue #238; it then shows in the trash and in Analytics), and a 9c student who left the course after the exam.
import fs from 'node:fs';
import path from 'node:path';
import { open, login, BASE, STATE, readState, writeState, pastePoints } from './lib.mjs';

const ids = readState('exams.json', {});
const courses = readState('courses.json', {});
const done = readState('progress.json', {});
const STUDENTS = JSON.parse(fs.readFileSync(new URL('./data/students.json', import.meta.url), 'utf8'));
const { ctx, page } = await open({ profile: 'berger' });
await login(page, 'berger');

if (!done['old-9b']) {
  // Last year's exam of 9b (today's 10b), linked to last year's course and its students.
  await page.goto(BASE + '/exam/new');
  await page.waitForTimeout(3000);
  const d = page.getByRole('dialog').last();
  await d.getByLabel(/^Kurs/).selectOption(courses['10b-from']);
  await page.waitForTimeout(800);
  await d.getByLabel(/^Testart/).fill('Stegreifaufgabe');
  await d.getByLabel(/^Nr\./).fill('3');
  await d.getByLabel(/^Lehrernachname/).fill('Berger');
  await d.getByLabel(/^Datum/).fill('23.06.2026');
  await d.getByLabel(/^Arbeitszeit/).fill('20');
  await d.getByRole('button', { name: /Prüfung anlegen und Aufgaben wählen/ }).click();
  await page.waitForURL((u) => /\/exam\/[^/]+\/content$/.test(u.pathname), { timeout: 60000 });
  ids['old-9b'] = page.url().split('/exam/')[1].split(/[/?]/)[0];
  writeState('exams.json', ids);
  const search = page.getByRole('textbox', { name: /Aufgabenbibliothek nach Name/ });
  for (const q of ['Caesar', 'Gruppe A']) {
    await search.fill(q); // NOSONAR: UI steps run in order in one browser
    await page.waitForTimeout(600); // NOSONAR: UI steps run in order in one browser
    await page.getByRole('checkbox', { name: /Zur Prüfung hinzufügen/ }).first().check(); // NOSONAR: UI steps run in order in one browser
  }
  await page.getByRole('button', { name: /Verknüpfte Aufgaben übernehmen/ }).click();
  await page.waitForTimeout(3000);
  await page.goto(`${BASE}/exam/${ids['old-9b']}/students`);
  const take = page.getByRole('dialog').filter({ hasText: /Schüler:innen aus/ });
  await take.waitFor({ timeout: 30000 });
  await take.getByRole('button', { name: /^Übernehmen$/ }).click();
  await take.waitFor({ state: 'hidden', timeout: 30000 });
  await page.waitForTimeout(2000);
  await pastePoints(page, ids['old-9b'], path.join(STATE, 'paper-9b.tsv'));
  // Open the statistics once so the anonymised statistics record is written before the delete.
  await page.goto(`${BASE}/exam/${ids['old-9b']}/results`);
  await page.waitForTimeout(8000);
  done['old-9b'] = true;
  writeState('progress.json', done);
}

if (!done['old-9b-deleted']) {
  await page.goto(BASE + '/');
  await page.waitForTimeout(4000);
  const row = page.getByRole('checkbox', { name: /Stegreifaufgabe 3 · Informatik 9b/ });
  if (!(await row.count())) await page.getByRole('button', { name: /Schuljahr 2025\/26/ }).click(); // past years start collapsed
  await row.check();
  await page.getByRole('button', { name: /^Löschen$/ }).first().click();
  const d = page.locator('[role=dialog], [role=alertdialog]').last();
  await d.waitFor();
  const keep = d.getByLabel(/persönlichen Statistik/);
  if ((await keep.count()) && !(await keep.isChecked())) await keep.check();
  await d.getByRole('button', { name: /löschen|Papierkorb/i }).last().click();
  await d.waitFor({ state: 'hidden', timeout: 30000 });
  await page.waitForTimeout(2000);
  done['old-9b-deleted'] = true;
  writeState('progress.json', done);
}

if (!done['archived-9b']) {
  await page.goto(`${BASE}/courses/${courses['10b-from']}`);
  await page.waitForTimeout(4000);
  await page.getByRole('button', { name: /Weitere Aktionen/ }).click();
  await page.getByRole('button', { name: /^Archivieren$/ }).or(page.getByRole('menuitem', { name: /^Archivieren$/ })).first().click();
  const confirm = page.getByRole('dialog').getByRole('button', { name: /Archivieren/ });
  if (await confirm.count()) await confirm.last().click();
  await page.waitForTimeout(2000);
  done['archived-9b'] = true;
  writeState('progress.json', done);
}

if (!done['left-9c']) {
  // A student who changed schools after the 9c exam: greyed out in the course, kept in the exam with the result.
  const leaver = STUDENTS['9c'].find((s) => s.leftOn);
  await page.goto(`${BASE}/courses/${courses['9c']}`);
  await page.waitForTimeout(4000);
  await page.locator('main table tbody tr').filter({ hasText: leaver.name }).getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Austritt eintragen' }).first().click();
  const d = page.getByRole('dialog').last();
  await d.getByLabel(/Ausgetreten am/).fill(leaver.leftOn);
  await d.getByLabel(/Notiz/).fill(leaver.leftNote);
  await d.getByRole('button', { name: /Austritt speichern/ }).click();
  await d.waitFor({ state: 'hidden' });
  await page.waitForTimeout(1500);
  done['left-9c'] = true;
  writeState('progress.json', done);
}
await ctx.close();
