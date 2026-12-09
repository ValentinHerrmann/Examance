// Seed the exercise libraries: the colleague's shared exercises, then the demo teacher's own
// (incl. a second variant), a copy of a shared exercise and a change proposed back to it.
import fs from 'node:fs';
import { open, login, shot, BASE, setCodeMirror, readState, writeState } from './lib.mjs';

const LIB = JSON.parse(fs.readFileSync(new URL('./data/library.json', import.meta.url), 'utf8'));
const done = readState('progress.json', {});

async function fillMc(page, ed, mc) {
  await ed.getByRole('button', { name: /Multiple Choice/ }).click();
  await setCodeMirror(page, ed, mc.question, 0);
  const inputs = ed.getByPlaceholder(/Text für Option/);
  const add = ed.getByRole('button', { name: /Option hinzufügen/ });
  while ((await inputs.count()) < mc.options.length) await add.click(); // NOSONAR: UI steps run in order in one browser
  const boxes = ed.getByRole('checkbox', { name: /Option als korrekt markieren/ });
  for (let i = 0; i < mc.options.length; i++) {
    await fillOption(inputs.nth(i), boxes.nth(i), mc.options[i]); // NOSONAR: UI steps run in order in one browser
  }
}

async function fillOption(input, box, [text, correct]) {
  await input.fill(text);
  if ((await box.isChecked()) !== correct) await box.click();
}

/** After every save of an own, never-asked exercise the app asks whether to share it (issue #263). */
export async function answerShareQuestion(page, share) {
  const q = page.getByRole('dialog').filter({ hasText: /Diese Aufgabe mit anderen teilen/ });
  await q.waitFor({ timeout: 8000 }).catch(() => {});
  if (!(await q.count())) return;
  if (share) {
    await q.getByLabel(/keine personenbezogenen Daten/).check();
    await q.getByRole('button', { name: /Ja, teilen/ }).click();
  } else {
    await q.getByRole('button', { name: /Nein, nicht teilen/ }).click();
  }
  await q.waitFor({ state: 'hidden', timeout: 15000 });
  await page.waitForTimeout(600);
}

async function createExercise(page, ex) {
  if (ex.variantOf) return;
  if (await page.getByRole('heading', { name: ex.name, level: 3 }).count()) return;
  await page.getByRole('button', { name: /Neue Aufgabe erstellen/ }).first().click();
  const ed = page.getByRole('dialog').last();
  await ed.waitFor();
  await ed.getByLabel(/^Name \*$/).fill(ex.name);
  await ed.getByLabel(/^Thema \*$/).fill(ex.topic);
  await ed.getByLabel(/^Klasse$/).fill(ex.grade);
  await ed.getByLabel(/^Fach$/).fill(ex.subject);
  if (ex.variantKey) await ed.getByPlaceholder(/z\. B\. Moebel/).first().fill(ex.variantKey);
  if (ex.mc) await fillMc(page, ed, ex.mc);
  else await setCodeMirror(page, ed, ex.latex, 0);
  await page.waitForTimeout(400);
  await ed.getByRole('button', { name: /Aufgabe speichern/ }).click();
  await page.locator('[aria-labelledby="exercise-editor-title"]').waitFor({ state: 'hidden', timeout: 30000 });
  await answerShareQuestion(page, ex.share);
  console.log('created', ex.name);
}

async function createVariant(page, ex) {
  const head = page.getByRole('heading', { name: ex.variantOf, level: 3 });
  if (await page.getByText(/2 Varianten/).count()) return;
  await head.click();
  await page.waitForTimeout(800);
  await page.getByRole('button', { name: /\+ Variante|Parallele Variante erstellen/ }).first().click();
  const ed = page.getByRole('dialog').last();
  await ed.waitFor();
  await ed.getByPlaceholder(/z\. B\. Moebel/).first().fill(ex.variantKey);
  await setCodeMirror(page, ed, ex.latex, 0);
  await page.waitForTimeout(400);
  await ed.getByRole('button', { name: /speichern/ }).last().click();
  await page.locator('[aria-labelledby="exercise-editor-title"]').waitFor({ state: 'hidden', timeout: 30000 });
  console.log('variant', ex.variantOf, ex.variantKey);
}

async function createExercises(page, list) {
  await page.goto(BASE + '/exercises');
  await page.waitForTimeout(3000);
  for (const ex of list) {
    await createExercise(page, ex); // NOSONAR: UI steps run in order in one browser
  }
  for (const ex of list.filter((e) => e.variantOf)) {
    await createVariant(page, ex); // NOSONAR: UI steps run in order in one browser
  }
}

{
  const { ctx, page } = await open({ profile: 'yilmaz' });
  await login(page, 'yilmaz', { mode: 'all-server' });
  await createExercises(page, LIB.yilmaz);
  await ctx.close();
}
{
  const { ctx, page } = await open({ profile: 'berger' });
  await login(page, 'berger', { mode: 'all-server' });
  await createExercises(page, LIB.berger);
  if (!done.copied) {
    // Take over a colleague's exercise, improve it, and propose the change back.
    await page.goto(BASE + '/exercises');
    await page.waitForTimeout(2500);
    await page.getByRole('button', { name: /Von anderen geteilt/ }).or(page.getByRole('tab', { name: /Von anderen geteilt/ })).first().click();
    await page.waitForTimeout(2500);
    await shot(page, 'seed-shared-tab');
    await page.getByRole('heading', { name: 'Tabellen normalisieren', level: 3 }).click();
    await page.waitForTimeout(800);
    await page.getByRole('button', { name: /In meine Bibliothek übernehmen/ }).first().click();
    await page.waitForTimeout(3000);
    done.copied = true;
    writeState('progress.json', done);
  }
  if (!done.proposed) {
    await page.goto(BASE + '/exercises');
    await page.waitForTimeout(2500);
    await page.getByRole('heading', { name: 'Tabellen normalisieren', level: 3 }).click();
    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: /^\+ Version$/ }).first().click();
    const ed = page.getByRole('dialog').last();
    await ed.waitFor();
    const improved = LIB.yilmaz.find((e) => e.name === 'Tabellen normalisieren').latex.replace(
      String.raw`an. \BE`,
      String.raw`an. Unterstreiche die Primärschlüssel und kennzeichne Fremdschlüssel mit einem Pfeil. \BE`);
    await setCodeMirror(page, ed, improved, 0);
    await page.waitForTimeout(400);
    await ed.getByRole('button', { name: /speichern/ }).last().click();
    await page.locator('[aria-labelledby="exercise-editor-title"]').waitFor({ state: 'hidden', timeout: 30000 });
    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: /Weitere Aktionen/ }).first().click();
    await page.getByText(/Dem Original vorschlagen/).first().click();
    const modal = page.getByRole('dialog').last();
    await modal.waitFor();
    await page.waitForTimeout(1000);
    await shot(page, 'seed-propose');
    const note = modal.locator('textarea');
    if (await note.count()) await note.first().fill('Ich habe einen Hinweis zur Darstellung der Schlüssel ergänzt – in meiner 10a gab es dazu viele Rückfragen.');
    await modal.getByRole('button', { name: /Vorschlag senden/ }).click();
    await page.waitForTimeout(2500);
    done.proposed = true;
    writeState('progress.json', done);
  }
  await ctx.close();
}
