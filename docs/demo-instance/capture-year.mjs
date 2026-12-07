// Captures of the school-year features (0.10: start page, gradebook, criterion sheets, participation, scan repair, font size, stamp preview) into .state/shots/.
// Usage: node capture-year.mjs [name ...]   (no names = all). Data from seed-grades.mjs; assets.py turns them into docs/screenshots/.
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { open, login, shot, readState, STATE, openBooklet, pickRow, solution, snap, scrollTo, go, dialog } from './lib.mjs';

const ids = readState('exams.json', {});
const courses = readState('courses.json', {});
const sheets = readState('sheets.json', {});
const only = process.argv.slice(2);
const want = (n) => !only.length || only.includes(n);
const any = (names) => names.some(want);
const sheet = (tab) => `/courses/${courses.q11}/grades/sheets/${sheets.q11}?tab=${tab}`;

async function desktop() {
  const T = ['home', 'gradebook', 'grade-import', 'grade-scheme', 'rubric-editor', 'presentation-plan', 'rubric-grading', 'presentation-results', 'seating-plan', 'participation-list', 'scan-merge', 'scan-tilt', 'exam-font-size', 'stamp-preview'];
  if (!any(T)) return;
  const { ctx, page } = await open({ profile: 'berger' });
  await login(page, 'berger');
  if (want('home')) {
    await go(page, '/', 6000);
    await shot(page, 'home');
  }
  if (want('gradebook')) {
    await go(page, `/courses/${courses['10b']}/grades`, 6000);
    await shot(page, 'gradebook');
  }
  if (want('grade-import')) {
    // A pasted list with its preview, closed without importing.
    await go(page, `/courses/${courses['10b']}/grades`);
    await page.getByRole('button', { name: 'Noten importieren' }).click();
    const d = dialog(page);
    await d.locator('textarea').fill('Name\tReferat\nAlbrecht, Lea\t2+\nBauer, Henri\t3\nBergmann, Jonas\t1-\nBergmann, Noah\t2\nBrandt, Luis\t3-\nDemir, Sami\t4+\nDietrich, Carla\t2');
    await d.getByRole('button', { name: 'Übernehmen' }).click();
    await page.waitForTimeout(2500);
    await dialog(page).locator('select').filter({ hasText: 'Art wählen' }).first().selectOption({ label: 'Referat / Präsentation' });
    await page.waitForTimeout(800);
    await snap(page, 'grade-import', dialog(page));
    await page.keyboard.press('Escape');
  }
  if (want('grade-scheme')) {
    await page.setViewportSize({ width: 1600, height: 1300 });
    await go(page, `/courses/${courses['10b']}/grades`);
    await page.getByRole('button', { name: 'Bewertungsschema' }).click();
    await page.waitForTimeout(1500);
    await snap(page, 'grade-scheme', dialog(page));
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1600, height: 1000 });
  }
  if (want('rubric-editor')) {
    await go(page, '/rubrics');
    await page.locator('main section, main article, main div').filter({ has: page.getByText('Referat Informatik', { exact: true }) }).getByRole('button', { name: 'Bearbeiten' }).last().click();
    await page.waitForTimeout(2500);
    await shot(page, 'rubric-editor');
    await page.keyboard.press('Escape');
  }
  for (const [name, tab] of [['presentation-plan', 'plan'], ['rubric-grading', 'grade'], ['presentation-results', 'results']]) {
    if (!want(name)) continue;
    await go(page, sheet(tab), 6000); // NOSONAR: UI steps run in order in one browser
    if (tab === 'grade') {
      // Group 3 presents today: content done for the group, the talk still open per person.
      await page.getByText('Martin, Nina', { exact: true }).first().click(); // NOSONAR
      await page.waitForTimeout(2000); // NOSONAR
    }
    await shot(page, name); // NOSONAR
  }
  if (want('participation-list')) {
    await go(page, `/courses/${courses['9c']}/participation`, 6000);
    await shot(page, 'participation-list');
  }
  if (want('seating-plan')) {
    await go(page, `/courses/${courses['9c']}/participation`, 6000);
    await page.getByRole('button', { name: 'Sitzplan', exact: true }).click();
    await page.waitForTimeout(3000);
    await shot(page, 'seating-plan');
  }
  if (want('scan-merge')) {
    // Lea Hoffmann's second page came in a later upload without sticker; the dialog offers her scan, left unconfirmed.
    await go(page, `/exam/${ids['10a']}/scan`, 8000);
    await page.getByRole('button', { name: 'Schüler zuordnen' }).first().click();
    await page.waitForTimeout(2500);
    const d = dialog(page);
    const target = d.locator('select').first();
    const opt = await target.locator('option').evaluateAll((o) => o.find((x) => x.text.includes('Hoffmann'))?.value);
    if (opt) await target.selectOption(opt);
    await page.waitForTimeout(2500);
    await snap(page, 'scan-merge', d);
    await page.keyboard.press('Escape');
  }
  if (want('scan-tilt')) {
    await go(page, `/exam/${ids['10a']}/scan`, 8000);
    await page.locator('tr').filter({ hasText: 'Hoffmann, Lea' }).getByRole('button', { name: /schief/ }).first().click();
    await page.waitForTimeout(10000);
    await shot(page, 'scan-tilt');
    await page.keyboard.press('Escape');
  }
  if (want('exam-font-size')) {
    await go(page, `/exam/${ids.q11}/layout`, 6000);
    await scrollTo(page, page.getByText('Schriftgröße', { exact: true }), 260);
    await shot(page, 'exam-font-size');
  }
  if (want('stamp-preview')) {
    // The "?" stamp picked; the pointer over part b shows where it would land.
    await openBooklet(page, ids['10b'], 'F7A9BG');
    await solution(page, false);
    await pickRow(page, 'Teilaufgabe b)');
    await page.getByRole('button', { name: /^\?(\s*\?)?$/ }).first().click();
    for (let i = 0; i < 2; i++) { await page.getByRole('button', { name: /Vergrößern/ }).first().click(); await page.waitForTimeout(600); } // NOSONAR: UI steps run in order in one browser
    // Part b's answer line, as a fraction of the compiled page (where mkscans.py wrote it), brought to the middle of the window.
    const frac = Number(execFileSync(process.env.DEMO_PYTHON || 'python3', ['-I', '-c', `
import sys, pymupdf
page = pymupdf.open(sys.argv[1])[0]
y = next(b[3] + 6 for b in page.get_text("blocks") if "in eine Hexadezimalzahl um" in b[4].replace("\\n", " "))
print((y + 20) / page.rect.height)
`, path.join(STATE, 'exam-10b.pdf')], { encoding: 'utf8' }));
    const pg = page.locator('[data-page="1"]');
    let box = await pg.boundingBox();
    await page.mouse.move(box.x + box.width / 2, 500);
    await page.mouse.wheel(0, box.y + box.height * frac - 500);
    await page.waitForTimeout(1500);
    box = await pg.boundingBox();
    await page.mouse.move(box.x + box.width * 0.8, box.y + box.height * frac);
    await page.waitForTimeout(1200);
    await shot(page, 'stamp-preview');
  }
  await ctx.close();
}

/** Participation on a phone, as it is used in class. */
async function phone() {
  if (!any(['participation-phone', 'note-sheet'])) return;
  const { ctx, page } = await open({ profile: 'berger-phone', device: 'Pixel 7' });
  await login(page, 'berger');
  await go(page, `/courses/${courses['9c']}/participation`, 6000);
  if (want('participation-phone')) await shot(page, 'participation-phone');
  if (want('note-sheet')) {
    await page.getByRole('button', { name: /^Celik, Sofia, Einträge/ }).click();
    await page.waitForTimeout(1500);
    await shot(page, 'note-sheet');
    await page.keyboard.press('Escape');
  }
  await ctx.close();
}

/** The 1280 px window of the UI tour posters. */
async function tour() {
  const T = ['home', 'gradebook', 'rubric'];
  if (!T.some((n) => want('tour-' + n))) return;
  const t = (n) => want('tour-' + n);
  const { ctx, page } = await open({ profile: 'berger', width: 1280, height: 800 });
  await login(page, 'berger');
  if (t('home')) {
    await go(page, '/', 6000);
    await shot(page, 'tour-home');
  }
  if (t('gradebook')) {
    await go(page, `/courses/${courses['10b']}/grades`, 6000);
    await shot(page, 'tour-gradebook');
  }
  if (t('rubric')) {
    await go(page, sheet('grade'), 6000);
    await page.getByText('Martin, Nina', { exact: true }).first().click();
    await page.waitForTimeout(2000);
    await shot(page, 'tour-rubric');
  }
  await ctx.close();
}

await desktop();
await phone();
await tour();
