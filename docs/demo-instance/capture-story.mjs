// Screenshots for the story-driven UI deck and posters (0.10.1).
// Each capture is the whole 1280 × 800 window (2x); assets.py story cuts it to the slide slot (crop boxes in CSS px), so app text prints at about its real size.
// Usage: node capture-story.mjs [name ...]; PNGs go to .state/shots/story/, assets.py story writes docs/screenshots/story/*.jpg.
import fs from 'node:fs';
import path from 'node:path';
import { open, login, SHOTS, readState, openBooklet, pickRow, solution, go, dialog, scrollTo, setCodeMirror } from './lib.mjs';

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

async function teacher() { // NOSONAR: a linear list of UI steps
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
    await go(page, `/courses/${courses.q12}/grades/sheets/${sheets.q12}?tab=grade`, 6000);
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

async function snippets() {
  if (!want('snippets')) return;
  // 4x so the drawings stay sharp on an A2 poster.
  const { ctx, page } = await open({ profile: 'berger', width: 1280, height: 800, scale: 4 });
  await login(page, 'berger');
  // One subject snippet per palette tab, inserted into an unsaved new exercise: the chip and the drawn preview page, for the "click → result" tiles.
  const picks = [['Mathematik', 'Funktionsgraph', 'math'], ['Informatik', 'Klassendiagramm', 'cs'], ['Physik', 'Schaltplan', 'phys'], ['Chemie', 'Strukturformel', 'chem'], ['Biologie', 'Kreuzungsschema', 'bio'], ['Sprachen & Gesellschaft', 'Lückentext', 'lang']];
  await go(page, '/exercises');
  await page.getByRole('button', { name: 'Neue Aufgabe erstellen' }).first().click();
  await page.waitForTimeout(2500);
  const ed = dialog(page);
  const palette = ed.getByRole('button', { name: /LaTeX-Bausteine einfügen/ });
  if ((await palette.getAttribute('aria-expanded')) !== 'true') await palette.click();
  // The exact PDF carries no caret or selection; the drawn-pages choice is restored below, since it is saved for the account.
  let exact = false;
  for (const [tab, chip, key] of picks) { // NOSONAR: UI steps run in order in one browser
    await setCodeMirror(page, ed, '\\begin{Aufgabe}{Beispiel}\n\n\\end{Aufgabe}'); // NOSONAR: UI steps run in order in one browser
    await page.keyboard.press('Control+Home'); // NOSONAR: UI steps run in order in one browser
    await page.keyboard.press('ArrowDown'); // NOSONAR: UI steps run in order in one browser
    await ed.getByRole('group', { name: 'Fach-Bausteine' }).getByRole('button', { name: tab, exact: true }).click(); // NOSONAR: UI steps run in order in one browser
    await page.waitForTimeout(500); // NOSONAR: UI steps run in order in one browser
    const button = ed.getByRole('button', { name: chip, exact: true }).first();
    await page.mouse.move(5, 5); // NOSONAR: UI steps run in order in one browser
    await page.waitForTimeout(300); // NOSONAR: UI steps run in order in one browser
    await button.screenshot({ path: path.join(OUT, `snippet-${key}-chip.png`) }); // NOSONAR: UI steps run in order in one browser
    await button.click(); // NOSONAR: UI steps run in order in one browser
    await ed.locator('.cm-content').first().click(); // NOSONAR: UI steps run in order in one browser
    await page.keyboard.press('Control+End'); // the placeholder selection would show on the page; the end of the source maps to nothing printed // NOSONAR: UI steps run in order in one browser
    await page.mouse.move(5, 5); // NOSONAR: UI steps run in order in one browser
    await ed.getByRole('button', { name: /Live-Vorschau PDF/ }).click(); // NOSONAR: UI steps run in order in one browser
    for (let k = 0; k < 30 && (await page.getByText(/Kompiliert/).count()); k++) await page.waitForTimeout(2000); // NOSONAR: sequential poll for the compile to settle
    await page.waitForTimeout(9000); // NOSONAR: UI steps run in order in one browser
    if (!exact) { await ed.getByText('Exaktes PDF', { exact: true }).click(); exact = true; await page.waitForTimeout(6000); } // NOSONAR: UI steps run in order in one browser
    await page.screenshot({ path: path.join(OUT, `snippet-${key}-full.png`) }); // NOSONAR: UI steps run in order in one browser
  }
  await ed.getByText('Gezeichnete Seiten', { exact: true }).click();
  await page.waitForTimeout(1500);
  await page.keyboard.press('Escape');
  await ctx.close();
}

async function phone() {
  if (!want('phone')) return;
  const { ctx, page } = await open({ profile: 'berger-phone', device: 'Pixel 7' });
  await login(page, 'berger');
  await go(page, `/courses/${courses['9c']}/participation`, 7000);
  // The page opens on the seating plan: the plan, then the sheet a tap on Sofia's seat opens (the promo's phone pair).
  const seat = page.getByRole('button', { name: /^Celik, Sofia/ }).first();
  await seat.evaluate((el) => { el.style.boxShadow = 'inset 0 0 0 7px #f2b134'; el.style.background = 'rgb(242 177 52 / 0.28)'; }); // marks the tapped seat for the promo pair
  await page.screenshot({ path: path.join(OUT, 'phone-seat.png') });
  await seat.evaluate((el) => { el.style.boxShadow = ''; el.style.background = ''; });
  await seat.click();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: path.join(OUT, 'phone-seat-note.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(1000);
  await page.getByRole('button', { name: 'Liste', exact: true }).first().click();
  await page.waitForTimeout(2000);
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
await snippets();
await phone();
await student();
