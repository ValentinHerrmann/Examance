// Screenshots for the story-driven UI deck and posters (0.10.1).
// Each capture is the whole 1280 × 800 window (2x); assets.py story cuts it to the slide slot (crop boxes in CSS px), so app text prints at about its real size.
// Usage: node capture-story.mjs [name ...]; PNGs go to .state/shots/story/, assets.py story writes docs/screenshots/story/*.jpg.
import fs from 'node:fs';
import path from 'node:path';
import { open, login, BASE, SHOTS, readState, openBooklet, pickRow, solution, go, dialog, scrollTo } from './lib.mjs';

const ids = readState('exams.json', {});
const courses = readState('courses.json', {});
const sheets = readState('sheets.json', {});
const links = readState('result-links.json', []);
const only = process.argv.slice(2);
const want = (n) => !only.length || only.includes(n);
const OUT = path.join(SHOTS, 'story');
fs.mkdirSync(OUT, { recursive: true });

async function zoomIn(page, steps) {
  for (let i = 0; i < steps; i++) { await page.getByRole('button', { name: /Vergrößern/ }).first().click(); await page.waitForTimeout(500); } // NOSONAR: UI steps run in order in one browser
}

async function teacher() {
  const { ctx, page } = await open({ profile: 'berger', width: 1280, height: 800 });
  await login(page, 'berger');

  if (want('library')) {
    await go(page, '/exercises');
    await page.getByRole('heading', { name: 'SQL-Abfragen mit JOIN', level: 3 }).click();
    await page.waitForTimeout(1500);
    await scrollTo(page, page.getByRole('heading', { name: 'SQL-Abfragen mit JOIN', level: 3 }), 220);
    await page.screenshot({ path: path.join(OUT, 'library-full.png') });
  }
  if (want('ai-exercise')) {
    await go(page, '/exercises');
    await page.getByRole('heading', { name: 'SQL-Abfragen mit JOIN', level: 3 }).click();
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: /^Bearbeiten$/, disabled: false }).first().click();
    await page.waitForTimeout(2500);
    const ed = dialog(page);
    await ed.getByRole('button', { name: /Live-Vorschau PDF/ }).click();
    for (let k = 0; k < 30 && (await page.getByText(/Kompiliert/).count()); k++) await page.waitForTimeout(3000); // NOSONAR: sequential poll for the compile to settle
    const pane = ed.getByText('Aufgabe PDF', { exact: true });
    if (await pane.count()) { await pane.first().click(); await page.waitForTimeout(2500); }
    await page.waitForTimeout(15000);
    await page.screenshot({ path: path.join(OUT, 'ai-exercise-full.png') });
    await page.keyboard.press('Escape');
  }
  if (want('latex-editor')) {
    // The editor with the building-block palette open next to the drawn preview page.
    await go(page, '/exercises');
    await page.getByRole('heading', { name: 'Binärzahlen umrechnen', level: 3 }).click();
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: /^Bearbeiten$/, disabled: false }).first().click();
    await page.waitForTimeout(2500);
    const ed = dialog(page);
    await ed.getByRole('button', { name: /Live-Vorschau PDF/ }).click();
    for (let k = 0; k < 30 && (await page.getByText(/Kompiliert/).count()); k++) await page.waitForTimeout(3000); // NOSONAR: sequential poll for the compile to settle
    await page.waitForTimeout(12000);
    await ed.getByRole('button', { name: /LaTeX-Bausteine einfügen/ }).click();
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(OUT, 'latex-editor-full.png') });
    await page.keyboard.press('Escape');
  }
  if (want('exam-pdf')) {
    await go(page, `/exam/${ids['10b']}/content`);
    await page.getByRole('button', { name: /Live-Vorschau PDF/ }).click();
    await page.getByText(/Scan-Vorlage gespeichert|Kompiliert|aktuell/).first().waitFor({ timeout: 300000 }).catch(() => {});
    await page.waitForTimeout(8000);
    await page.screenshot({ path: path.join(OUT, 'exam-pdf-full.png') });
  }
  if (want('grading')) {
    // The annotated showcase booklet, zoomed onto the stamps that add up to the points.
    await openBooklet(page, ids['10b'], 'F7A9BG');
    await solution(page, false);
    await pickRow(page, 'Teilaufgabe a)');
    await zoomIn(page, 2);
    await page.mouse.move(500, 450);
    await page.mouse.wheel(0, 520);
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(OUT, 'grading-full.png') });
  }
  if (want('grading-pass')) {
    await go(page, `/exam/${ids['10b']}/grade/exercises`, 6000);
    await page.getByRole('link', { name: /Von Anfang an/ }).nth(1).click();
    await page.waitForTimeout(9000);
    await solution(page, true);
    await page.screenshot({ path: path.join(OUT, 'grading-pass-full.png') });
    await solution(page, false);
  }
  if (want('mc')) {
    await go(page, `/exam/${ids['10b']}/grade/mc`, 7000);
    await page.getByRole('link', { name: /Element überprüfen/ }).first().click();
    await page.waitForTimeout(15000);
    await page.screenshot({ path: path.join(OUT, 'mc-full.png') });
  }
  if (want('results')) {
    await go(page, `/exam/${ids['10b']}/results`, 6000);
    await scrollTo(page, page.getByText('Noten- und Prozentverteilung'), 120);
    await page.screenshot({ path: path.join(OUT, 'results-full.png') });
  }
  if (want('share')) {
    await go(page, `/exam/${ids['10b']}/review`, 6000);
    await page.screenshot({ path: path.join(OUT, 'share-full.png') });
  }
  if (want('home')) {
    await go(page, '/', 6000);
    await page.screenshot({ path: path.join(OUT, 'home-full.png') });
  }
  if (want('gradebook')) {
    await go(page, `/courses/${courses['10b']}/grades`, 6000);
    await page.screenshot({ path: path.join(OUT, 'gradebook-full.png') });
  }
  if (want('rubric-ai')) {
    await go(page, '/rubrics');
    await page.locator('main section, main article, main div').filter({ has: page.getByText('Website-Projekt (Klasse 10)', { exact: true }) }).getByRole('button', { name: 'Bearbeiten' }).last().click();
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(OUT, 'rubric-ai-full.png') });
    await page.keyboard.press('Escape');
  }
  if (want('rubric-grading')) {
    await go(page, `/courses/${courses.q11}/grades/sheets/${sheets.q11}?tab=grade`, 6000);
    await page.getByText('Martin, Nina', { exact: true }).first().click();
    await page.waitForTimeout(2000);
    await page.screenshot({ path: path.join(OUT, 'rubric-grading-full.png') });
  }
  if (want('seating')) {
    await go(page, `/courses/${courses['9c']}/participation`, 7000);
    await page.screenshot({ path: path.join(OUT, 'seating-full.png') });
  }
  await ctx.close();
}

async function phone() {
  if (!want('phone')) return;
  const { ctx, page } = await open({ profile: 'berger-phone', device: 'Pixel 7' });
  await login(page, 'berger');
  await go(page, `/courses/${courses['9c']}/participation`, 7000);
  await page.screenshot({ path: path.join(OUT, 'phone-full.png') });
  await page.getByRole('button', { name: /^Celik, Sofia, Einträge/ }).click().catch(() => {});
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, 'phone-note.png') });
  await ctx.close();
}

async function student() {
  if (!want('student') || !links.length) return;
  const { ctx, page } = await open({ profile: 'student', width: 1280, height: 800 });
  await page.goto(links[0].uri);
  await page.waitForTimeout(9000);
  await page.screenshot({ path: path.join(OUT, 'student-full.png') });
  await ctx.close();
}

await teacher();
await phone();
await student();
