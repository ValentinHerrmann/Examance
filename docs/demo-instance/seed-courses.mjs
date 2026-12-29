// Seed the courses with their persistent students (issue #374): class lists from data/students.json (Mebis CSV, Q12 pasted),
// time extensions and large print, and 10b rolled over from last year's 9b. Leaving is recorded in seed-results.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { open, login, BASE, STATE, readState, writeState } from './lib.mjs';

const STUDENTS = JSON.parse(fs.readFileSync(new URL('./data/students.json', import.meta.url), 'utf8'));
// key → course; `from` is last year's course that the rollover turns into this one.
const COURSES = [
  { key: '10b', name: '10b', year: '2026/27', grade: '10', from: { name: '9b', year: '2025/26', grade: '9' } },
  { key: '10a', name: '10a', year: '2026/27', grade: '10' },
  { key: '9c', name: '9c', year: '2026/27', grade: '9' },
  { key: 'q12', name: 'Q12', year: '2026/27', grade: '12' },
];
const ids = readState('courses.json', {});
const { ctx, page } = await open({ profile: 'berger' });
await login(page, 'berger');

async function createCourse({ name, year, grade }) {
  await page.goto(BASE + '/courses');
  await page.waitForTimeout(3000);
  await page.getByRole('button', { name: /Neuer Kurs/ }).first().click();
  const d = page.getByRole('dialog').last();
  await d.getByLabel(/^Name/).fill(name);
  await d.getByLabel(/^Fach/).fill('Informatik');
  await d.getByLabel(/^Schuljahr/).fill(year);
  await d.getByLabel(/^Jahrgangsstufe/).fill(grade);
  await d.getByRole('button', { name: /Kurs anlegen/ }).click();
  await page.waitForURL(/\/courses\/[^/]+$/, { timeout: 30000 });
  await page.waitForTimeout(2500);
  return page.url().split('/courses/')[1];
}

/** A Mebis participant export (as `contactsFromMebisCsv` reads it) for the class, or a pasted list (Q12, no Mebis course); an empty course has the import on its page. */
async function importList(key, rows) {
  if (await page.getByText(`Schüler:innen (${rows.length})`).count()) return;
  if (key === 'q12') {
    await page.getByText('Einfügen', { exact: true }).click();
    await page.locator('main textarea').fill(rows.map((s) => `${s.name}\t${s.email}`).join('\n'));
    await page.getByRole('button', { name: /^Liste prüfen$/ }).click();
  } else {
    const csv = path.join(STATE, `mebis-${key}.csv`);
    const lines = rows.map((s) => { const [last, first] = s.name.split(', '); return `${first};${last};Teilnehmer/in${s.id};${s.email}`; });
    fs.writeFileSync(csv, ['Vorname;Nachname;ID;E-Mail-Adresse', ...lines].join('\n'));
    await page.locator('main input[type=file]').first().setInputFiles(csv);
  }
  await page.getByText(/ neu, \d{1,4} aktualisiert/).waitFor();
  await page.getByRole('button', { name: /^Übernehmen$/ }).last().click();
  await page.getByText(`Schüler:innen (${rows.length})`).waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
}

async function setSpecialNeeds(rows) {
  for (const s of rows.filter((x) => x.timeExtension || x.largePrint)) {
    const row = page.locator('main table tbody tr').filter({ hasText: s.name });
    await row.getByRole('button', { name: 'Bearbeiten' }).click(); // NOSONAR: UI steps run in order in one browser
    const d = page.getByRole('dialog').last();
    if (s.timeExtension) {
      await d.getByLabel('Zeitzuschlag', { exact: true }).fill(String(s.timeExtension)); // NOSONAR: UI steps run in order in one browser
      await d.getByLabel('Einheit des Zeitzuschlags').selectOption({ label: '%' }); // NOSONAR: UI steps run in order in one browser
    }
    if (s.largePrint) await d.getByLabel(/Großdruck/).check(); // NOSONAR: UI steps run in order in one browser
    await d.getByRole('button', { name: /Änderung\(en\) speichern/ }).click(); // NOSONAR: UI steps run in order in one browser
    await d.waitFor({ state: 'hidden' }); // NOSONAR: UI steps run in order in one browser
    await page.waitForTimeout(800); // NOSONAR: UI steps run in order in one browser
  }
}

async function rollover(c) {
  await page.getByRole('button', { name: 'Weitere Aktionen' }).click();
  await page.getByRole('menuitem', { name: /Ins nächste Schuljahr/ }).click();
  const d = page.getByRole('dialog').last();
  await d.getByLabel(/Name des neuen Kurses/).fill(c.name);
  await d.getByLabel(/^Schuljahr/).fill(c.year);
  // Last year's course stays open until seed-extras.mjs has linked last year's exam to it, then it is archived there.
  const archive = d.getByLabel(/Bisherigen Kurs archivieren/);
  if (await archive.isChecked()) await archive.uncheck();
  await d.getByRole('button', { name: /Neuen Kurs anlegen/ }).click();
  await page.waitForURL((u) => !u.pathname.endsWith(ids[`${c.key}-from`]), { timeout: 30000 });
  await page.waitForTimeout(2500);
  return page.url().split('/courses/')[1];
}

for (const c of COURSES) {
  if (ids[c.key]) continue;
  const rows = STUDENTS[c.key];
  if (c.from) {
    const fromId = ids[c.key + '-from'];
    if (fromId) await page.goto(`${BASE}/courses/${fromId}`); // NOSONAR: UI steps run in order in one browser
    else ids[`${c.key}-from`] = await createCourse(c.from); // NOSONAR: UI steps run in order in one browser
    writeState('courses.json', ids);
    await page.waitForTimeout(3000); // NOSONAR: UI steps run in order in one browser
    await importList(c.key, rows); // NOSONAR: UI steps run in order in one browser
    await setSpecialNeeds(rows); // NOSONAR: UI steps run in order in one browser
    ids[c.key] = await rollover(c); // NOSONAR: UI steps run in order in one browser
  } else {
    ids[c.key] = await createCourse(c); // NOSONAR: UI steps run in order in one browser
    await importList(c.key, rows); // NOSONAR: UI steps run in order in one browser
    await setSpecialNeeds(rows); // NOSONAR: UI steps run in order in one browser
  }
  writeState('courses.json', ids);
  console.log('course', c.name, ids[c.key]);
}
await ctx.close();
