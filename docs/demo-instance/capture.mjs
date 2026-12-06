// Capture the screenshots from the seeded demo instance into .state/shots/ (dark theme, 2x).
// Usage: node capture.mjs [name ...]   (no names = all; "tour-…" and "guide-…" names pick from those sets). assets.py turns them into docs/screenshots/.
// Each capture clips to the element it shows (snap), so assets.py only resizes and a layout change needs no new pixel boxes.
import { open, login, shot, BASE, readState, writeState, openBooklet, pickRow, scoreRow, solution } from './lib.mjs';

const ids = readState('exams.json', {});
const courses = readState('courses.json', {});
const links = readState('result-links.json', []);
const only = process.argv.slice(2);
const want = (n) => !only.length || only.includes(n);
const any = (names) => names.some(want);

/** Screenshot *target* (a locator, default the whole window) with *pad* px around it, cut to the window. */
async function snap(page, name, target, pad = 12) {
  if (!target) return shot(page, name);
  const loc = target.first();
  await loc.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const b = await loc.boundingBox();
  const vp = page.viewportSize();
  const x = Math.max(0, b.x - pad);
  const y = Math.max(0, b.y - pad);
  await shot(page, name, { clip: { x, y, width: Math.min(vp.width - x, b.width + 2 * pad), height: Math.min(vp.height - y, b.height + 2 * pad) } });
}

/** Scroll the app's single scroller so `locator` sits *offset* px below the top. */
async function scrollTo(page, locator, offset = 90) {
  await locator.first().evaluate((el, off) => {
    const main = document.querySelector('.app-main');
    main.scrollTo(0, el.getBoundingClientRect().top + main.scrollTop - off);
  }, offset);
  await page.waitForTimeout(600);
}

async function go(page, path, wait = 4500) {
  await page.goto(BASE + path);
  await page.waitForTimeout(wait);
}

const dialog = (page) => page.getByRole('dialog').last();

const main = (page) => page.locator('main').first();

/** Compile the open editor's live preview, wait until it settles, then show its exercise PDF pane. */
async function previewExercisePdf(page, ed) {
  await ed.getByRole('button', { name: /Live-Vorschau PDF/ }).click();
  for (let k = 0; k < 30 && (await page.getByText(/Kompiliert/).count()); k++) await page.waitForTimeout(3000); // NOSONAR: sequential poll for the compile to settle
  const pane = ed.getByText('Aufgabe PDF', { exact: true });
  if (await pane.count()) { await pane.first().click(); await page.waitForTimeout(2500); }
  await page.waitForTimeout(20000);
}

async function editExercise(page, name) {
  await go(page, '/exercises');
  await page.getByRole('heading', { name, level: 3 }).click();
  await page.waitForTimeout(1200);
  await page.getByRole('button', { name: /^Bearbeiten$/, disabled: false }).first().click();
  await page.waitForTimeout(2500);
  return dialog(page);
}

/** The exam's Content step with its preview compiled (the scan template is saved with it). */
async function examContent(page, key) {
  await go(page, `/exam/${ids[key]}/content`);
  await page.getByRole('button', { name: /Live-Vorschau PDF/ }).click();
  await page.getByText(/Scan-Vorlage gespeichert|Kompiliert|aktuell/).first().waitFor({ timeout: 300000 }).catch(() => {});
  await page.waitForTimeout(8000);
}

/** The new-exam dialog filled for a course, closed again without creating anything. */
async function newExamDialog(page) {
  await go(page, '/exam/new', 3000);
  const d = dialog(page);
  await d.getByLabel(/^Kurs/).selectOption(courses['10a']);
  await page.waitForTimeout(800);
  await d.getByLabel(/^Testart/).fill('Stegreifaufgabe');
  await d.getByLabel(/^Nr\./).fill('2');
  await d.getByLabel(/^Lehrernachname/).fill('Berger');
  await d.getByLabel(/^Datum/).fill('19.01.2027');
  await d.getByLabel(/^Arbeitszeit/).fill('20');
  await d.getByLabel(/^Thema/).fill('Objektorientierung');
  await d.getByLabel(/^Lehrernachname/).focus(); // closes the topic suggestions
  await page.waitForTimeout(800);
  return d;
}

/** The submission id of *name*'s booklet, read from the scan list (the grade page names nobody). */
async function submissionOf(page, key, name) {
  await go(page, `/exam/${ids[key]}/scan`, 8000);
  const row = page.locator('tr').filter({ has: page.getByRole('cell', { name, exact: true }) });
  return (await row.locator('td[title^="Abgabe-ID: "]').getAttribute('title')).replace('Abgabe-ID: ', '');
}

async function teacher() {
  const T = ['dashboard', 'library', 'editor', 'editor-mc', 'exam-new', 'exam-setup', 'exam-overview', 'layout', 'print', 'courses', 'course', 'rollover', 'exam-students', 'timer', 'scan', 'grading', 'grading-start', 'grading-pass', 'ai-review', 'mc-review', 'results', 'paper', 'share', 'objections', 'objection-reply', 'analytics', 'shared', 'share-confirm', 'trash', 'agents', 'agent-token'];
  if (!any(T)) return;
  const { ctx, page } = await open({ profile: 'berger' });
  await login(page, 'berger');

  if (want('dashboard')) {
    await go(page, '/exams');
    await shot(page, 'dashboard');
  }
  if (want('library')) {
    await go(page, '/exercises');
    await page.getByRole('heading', { name: 'Binärzahlen umrechnen', level: 3 }).click();
    await page.waitForTimeout(1500);
    await shot(page, 'library');
  }
  if (want('editor')) {
    const ed = await editExercise(page, 'Bubblesort nachvollziehen');
    await previewExercisePdf(page, ed);
    await shot(page, 'editor');
    await page.keyboard.press('Escape');
  }
  if (want('editor-mc')) {
    await editExercise(page, 'Personenbezogene Daten');
    await shot(page, 'editor-mc');
    await page.keyboard.press('Escape');
  }
  if (want('exam-new')) {
    await snap(page, 'exam-new', await newExamDialog(page));
    await page.keyboard.press('Escape');
  }
  if (want('exam-setup')) {
    await examContent(page, '10b');
    await shot(page, 'exam-setup');
  }
  if (want('exam-overview')) {
    await go(page, `/exam/${ids['10b']}`);
    await shot(page, 'exam-overview');
  }
  if (want('layout')) {
    await go(page, `/exam/${ids['10b']}/layout`);
    await page.getByText(/Beispielarbeit wird erstellt/).waitFor({ state: 'detached', timeout: 300000 }).catch(() => {});
    await page.waitForTimeout(3000);
    await shot(page, 'layout');
  }
  if (want('print')) {
    await go(page, `/exam/${ids['10b']}/print`);
    await page.getByRole('button', { name: /Druckdateien erstellen/ }).click();
    await page.getByRole('button', { name: /PDF herunterladen/ }).first().waitFor({ timeout: 600000 });
    const printed = page.getByRole('checkbox', { name: /^gedruckt/ }).first();
    if (!(await printed.isChecked())) await printed.check();
    await page.waitForTimeout(8000);
    await shot(page, 'print');
  }
  if (want('courses')) {
    await go(page, '/courses');
    await page.getByRole('button', { name: /^Archiv/ }).click();
    await page.waitForTimeout(800);
    await shot(page, 'courses');
  }
  if (want('course')) {
    await go(page, `/courses/${courses['9c']}`);
    await scrollTo(page, page.getByText(/^Schüler \(\d+\)$/), 330);
    await shot(page, 'course');
  }
  if (want('rollover')) {
    await go(page, `/courses/${courses['10a']}`);
    await page.getByRole('button', { name: /Ins nächste Schuljahr/ }).click();
    await page.waitForTimeout(1200);
    await snap(page, 'rollover', dialog(page));
    await page.keyboard.press('Escape');
  }
  if (want('exam-students')) {
    await go(page, `/exam/${ids['10b']}/students`);
    await shot(page, 'exam-students');
  }
  if (want('timer')) {
    await go(page, `/exam/${ids['10b']}/students`);
    await page.getByRole('button', { name: /^Timer$/ }).first().click();
    await page.waitForTimeout(1500);
    await snap(page, 'timer', dialog(page));
    await page.keyboard.press('Escape');
  }
  if (want('scan')) {
    await go(page, `/exam/${ids['10b']}/scan`, 8000);
    await shot(page, 'scan');
  }
  if (want('grading')) {
    await openBooklet(page, ids['10b'], 'F7A9BG'); // the annotated showcase booklet (seed-results.mjs)
    await solution(page, false);
    await pickRow(page, 'Teilaufgabe a)');
    await page.waitForTimeout(800);
    await shot(page, 'grading');
    // Halves of the poster's score-box image (assets.py joins them): the scanned page and the score card.
    await snap(page, 'boxes-page', page.locator('[data-page="1"]'), 0);
    await snap(page, 'boxes-card', page.locator('section[aria-label="Bewertung"]'), 0);
  }
  if (want('grading-start')) {
    await page.setViewportSize({ width: 1600, height: 560 });
    await go(page, `/exam/${ids['10a']}/grade/exercises`, 6000);
    await shot(page, 'grading-start');
    await page.setViewportSize({ width: 1600, height: 1000 });
  }
  if (want('grading-pass')) {
    // Exercise 3 of 10b, booklet by booklet, with the sample solution beside the cropped answer.
    await go(page, `/exam/${ids['10b']}/grade/exercises`, 6000);
    await page.getByRole('link', { name: /Von Anfang an/ }).nth(1).click();
    await page.waitForTimeout(9000);
    await solution(page, true);
    await shot(page, 'grading-pass');
  }
  if (want('ai-review')) {
    await go(page, `/exam/${ids['10a']}/grade/exercises`, 6000);
    await page.getByRole('link', { name: /Mit nächster unkorrigierter Arbeit beginnen/ }).click();
    await page.waitForTimeout(12000);
    await solution(page, true);
    await shot(page, 'ai-review');
    await solution(page, false);
  }
  if (want('mc-review')) {
    await page.setViewportSize({ width: 1600, height: 820 });
    await go(page, `/exam/${ids['10b']}/grade/mc`, 6000);
    await page.getByRole('button', { name: /Stichprobe/ }).first().click();
    await page.waitForTimeout(5000);
    await shot(page, 'mc-review');
    await page.setViewportSize({ width: 1600, height: 1000 });
  }
  if (want('results')) {
    await go(page, `/exam/${ids['10b']}/results`, 6000);
    await shot(page, 'results');
  }
  if (want('paper')) {
    await go(page, `/exam/${ids['9c']}/manual`, 5000);
    await shot(page, 'paper');
  }
  if (want('share')) {
    await go(page, `/exam/${ids['10b']}/review`, 6000);
    await shot(page, 'share');
  }
  if (want('objections')) {
    await go(page, `/exam/${ids['10b']}/review/objections`, 5000);
    await page.getByRole('button', { name: /^Alle$/ }).click();
    await page.waitForTimeout(800);
    await shot(page, 'objections');
  }
  if (want('objection-reply')) {
    // Peters' objection was answered by seed-share.mjs; its dialog shows the thread with the reply.
    await page.setViewportSize({ width: 1600, height: 760 });
    await page.goto(`${BASE}/exam/${ids['10b']}/grade?submissionId=${await submissionOf(page, '10b', 'Peters, Vincent')}`);
    await page.waitForTimeout(9000);
    await solution(page, false);
    await (await scoreRow(page, '3')).getByRole('button', { name: /Einspruch/ }).first().click();
    await page.waitForTimeout(2000);
    await snap(page, 'objection-reply', dialog(page));
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1600, height: 1000 });
  }
  if (want('analytics')) {
    await go(page, '/analytics', 7000);
    await shot(page, 'analytics');
    await scrollTo(page, page.getByText(/Schwierigkeits- & Fairnessvergleich/), 120);
    await shot(page, 'analytics-variants');
  }
  if (want('shared')) {
    await go(page, '/exercises');
    await page.getByRole('button', { name: /Von anderen geteilt/ }).or(page.getByRole('tab', { name: /Von anderen geteilt/ })).first().click();
    await page.waitForTimeout(2500);
    await page.getByRole('heading', { name: 'Türme von Hanoi', level: 3 }).click();
    await page.waitForTimeout(1500);
    await shot(page, 'shared');
  }
  if (want('share-confirm')) {
    // The share consent of an exercise not shared yet; closed without sharing.
    await go(page, '/exercises');
    await page.getByRole('heading', { name: 'Caesar-Verschlüsselung', level: 3 }).click();
    await page.waitForTimeout(1200);
    await page.getByRole('button', { name: 'Teilen…', exact: true }).first().click();
    await page.waitForTimeout(1200);
    await snap(page, 'share-confirm', dialog(page));
    await page.keyboard.press('Escape');
  }
  if (want('trash')) {
    await page.setViewportSize({ width: 1600, height: 440 });
    await go(page, '/trash');
    await shot(page, 'trash');
    await page.setViewportSize({ width: 1600, height: 1000 });
  }
  if (want('agents')) {
    await page.setViewportSize({ width: 1600, height: 1400 });
    await go(page, '/settings');
    await page.getByRole('link', { name: 'KI-Agenten (MCP)', exact: true }).click();
    await page.waitForTimeout(1500);
    await snap(page, 'agents', page.locator('#agents'), 4);
    await page.setViewportSize({ width: 1600, height: 1000 });
  }
  if (want('agent-token')) {
    // The new-access dialog filled in, not created.
    await page.setViewportSize({ width: 1600, height: 1300 });
    await go(page, '/settings');
    await page.getByRole('link', { name: 'KI-Agenten (MCP)', exact: true }).click();
    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: /Neuer Zugang/ }).first().click();
    const d = dialog(page);
    await d.getByLabel(/^Name/).fill('Claude Code am Schreibtisch');
    for (const re of [/Aufgaben lesen/, /Prüfungen lesen/, /Ergebnisse lesen/, /Scans lesen/, /Punkte vorschlagen/, /Scans markieren/]) {
      const box = d.getByRole('checkbox', { name: re }).first();
      if ((await box.count()) && (await box.isEnabled())) await box.check(); // NOSONAR: UI steps run in order in one browser
    }
    await page.waitForTimeout(800);
    await snap(page, 'agent-token', d);
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1600, height: 1000 });
  }
  await ctx.close();
}

async function student() {
  if (!any(['student-result', 'student-objection'])) return;
  // Mia Lang's result link (seed-share.mjs): graded paper, sample solution and her objection, which stays editable until the teacher opens it.
  const link = links.find((l) => l.name === 'Lang, Mia');
  const { ctx, page } = await open({ profile: 'student', height: 1100 });
  await page.goto(link.uri.replace(/^https?:\/\/[^/]+/, BASE));
  await page.waitForTimeout(14000);
  if (want('student-result')) await shot(page, 'student-result');
  if (want('student-objection')) {
    await page.getByRole('textbox', { name: /^Aufgabe 4 \(/ }).evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(1000);
    await shot(page, 'student-objection');
  }
  await ctx.close();
}

async function colleague() {
  if (!want('proposal')) return;
  const { ctx, page } = await open({ profile: 'yilmaz' });
  await login(page, 'yilmaz');
  await go(page, '/exercises');
  await page.getByRole('button', { name: /Vorschläge/ }).or(page.getByRole('tab', { name: /Vorschläge/ })).first().click();
  await page.waitForTimeout(2500);
  await page.getByRole('button', { name: /^Prüfen/ }).first().click();
  await page.waitForTimeout(2500);
  await snap(page, 'proposal', dialog(page));
  await ctx.close();
}

async function onboarding() {
  // Needs an account that has never signed in; reset.sh creates one ("weber").
  if (!want('onboarding') || readState('progress.json', {}).onboarded) return;
  const { ctx, page } = await open({ profile: 'weber' });
  const acc = (await import('./lib.mjs')).ACCOUNTS.weber;
  await page.goto(BASE + '/unlock');
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(2500);
  await page.getByLabel(/^(E-Mail|Email)$/).fill(acc.email);
  await page.getByLabel(/^(Passwort|Password)$/).fill(acc.password);
  await page.getByRole('button', { name: /(Verbinden|Connect|Anmelden)/ }).click();
  // Wait past the splash for the second-factor card, then clip to it.
  const heading = page.getByText(/Anmeldefaktor einrichten/).first();
  await heading.waitFor({ timeout: 30000 });
  await page.waitForTimeout(1500);
  await snap(page, 'onboarding-2fa', heading.locator('xpath=ancestor::*[contains(@class,"rounded")][1]'), 24);
  await login(page, 'weber', { formDone: true });
  await page.waitForTimeout(2500);
  await snap(page, 'onboarding-storage', dialog(page));
  writeState('progress.json', { ...readState('progress.json', {}), onboarded: true });
  await ctx.close();
}

async function admin() {
  const tabs = [['Konten', 'admin-accounts'], ['Freigaben', 'admin-approvals'], ['Domains', 'admin-domains'], ['Wartung', 'admin-maintenance']];
  if (!tabs.some(([, n]) => want(n))) return;
  const { ctx, page } = await open({ profile: 'admin', height: 1100 });
  await login(page, 'admin');
  await go(page, '/admin/users');
  for (const [tab, name] of tabs) {
    if (!want(name)) continue;
    await page.getByRole('tab', { name: new RegExp('^' + tab) }).click(); // NOSONAR: UI steps run in order in one browser
    await page.waitForTimeout(1500); // NOSONAR
    await snap(page, name, main(page), 0); // NOSONAR
  }
  await ctx.close();
}

async function zoomIn(page, steps = 2) {
  for (let i = 0; i < steps; i++) { await page.getByRole('button', { name: /Vergrößern/ }).first().click(); await page.waitForTimeout(500); } // NOSONAR: UI steps run in order in one browser
}

async function tourGrading(page) {
  // The annotated showcase booklet (seed-results.mjs: stamps on exercise 2 that add up to its points), zoomed onto the stamps.
  await openBooklet(page, ids['10b'], 'F7A9BG');
  await solution(page, false);
  await pickRow(page, 'Teilaufgabe a)');
  await zoomIn(page);
  await page.mouse.move(700, 450);
  await page.mouse.wheel(0, 520);
  await page.waitForTimeout(1500);
  await shot(page, 'tour-grading');
}

/** Narrower window for the UI tour posters: larger text once printed. Saved as tour-<name>.png. */
async function tour() {
  const T = ['variant-diff', 'editor', 'editor-mc', 'exam-new', 'exam-setup', 'layout', 'grading', 'ai-review', 'mc-review', 'paper', 'results', 'share', 'courses', 'library', 'proposal'];
  if (!T.some((n) => want('tour-' + n))) return;
  const t = (n) => want('tour-' + n);
  const { ctx, page } = await open({ profile: 'berger', width: 1280, height: 800 });
  await login(page, 'berger');
  if (t('editor')) {
    await page.setViewportSize({ width: 1280, height: 1000 });
    const ed = await editExercise(page, 'Bubblesort nachvollziehen');
    await previewExercisePdf(page, ed);
    await shot(page, 'tour-editor');
    await page.keyboard.press('Escape');
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  if (t('editor-mc')) {
    await editExercise(page, 'Personenbezogene Daten');
    await shot(page, 'tour-editor-mc');
    await page.keyboard.press('Escape');
  }
  if (t('exam-new')) {
    await snap(page, 'tour-exam-new', await newExamDialog(page));
    await page.keyboard.press('Escape');
  }
  if (t('exam-setup')) {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await examContent(page, '10b');
    await shot(page, 'tour-exam-setup');
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  if (t('layout')) {
    await page.setViewportSize({ width: 1280, height: 1000 });
    await go(page, `/exam/${ids['10b']}/layout`);
    await page.getByText(/Beispielarbeit wird erstellt/).waitFor({ state: 'detached', timeout: 300000 }).catch(() => {});
    await page.waitForTimeout(3000);
    await shot(page, 'tour-layout');
    await page.setViewportSize({ width: 1280, height: 800 });
  }
  if (t('grading')) await tourGrading(page);
  if (t('ai-review')) {
    await go(page, `/exam/${ids['10a']}/grade/exercises`, 6000);
    await page.getByRole('link', { name: /Mit nächster unkorrigierter Arbeit beginnen/ }).click();
    await page.waitForTimeout(12000);
    await shot(page, 'tour-ai-review');
  }
  if (t('results')) {
    await go(page, `/exam/${ids['10b']}/results`, 6000);
    await shot(page, 'tour-results');
  }
  if (t('share')) {
    await go(page, `/exam/${ids['10b']}/review`, 6000);
    await shot(page, 'tour-share');
  }
  if (t('courses')) {
    await go(page, `/courses/${courses['10b']}`);
    await shot(page, 'tour-courses');
  }
  if (t('variant-diff')) {
    await go(page, '/exercises');
    await page.getByRole('heading', { name: 'Binärzahlen umrechnen', level: 3 }).click();
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: /^Bearbeiten$/, disabled: false }).first().locator('xpath=following-sibling::*[1]').click();
    await page.waitForTimeout(800);
    await page.getByText('LaTeX-Diff vergleichen').first().click();
    await page.waitForTimeout(3000);
    await snap(page, 'tour-variant-diff', dialog(page));
    await page.keyboard.press('Escape');
  }
  if (t('library')) {
    await go(page, '/exercises');
    await page.getByRole('heading', { name: 'Binärzahlen umrechnen', level: 3 }).click();
    await page.waitForTimeout(1500);
    await shot(page, 'tour-library');
  }
  await ctx.close();
  if (t('mc-review')) {
    // Showcase booklet (mkscans.py CFG.showcase), in a landscape window as the poster's rows expect.
    const c = await open({ profile: 'berger', width: 1100, height: 900, scale: 2 });
    await login(c.page, 'berger');
    await go(c.page, `/exam/${ids['10b']}/grade/mc`, 7000);
    // Its question a) (cancelled and faint marks) is the only unsure item, listed first.
    await c.page.getByRole('link', { name: /Element überprüfen/ }).first().click();
    await c.page.waitForTimeout(15000);
    await shot(c.page, 'tour-mc-review');
    await c.ctx.close();
  }
  if (t('paper')) {
    // Narrow window: the points column holds one number.
    const c = await open({ profile: 'berger', width: 900, height: 800 });
    await login(c.page, 'berger');
    await go(c.page, `/exam/${ids['9c']}/manual`, 5000);
    await shot(c.page, 'tour-paper');
    await c.ctx.close();
  }
  if (t('proposal')) {
    const c = await open({ profile: 'yilmaz', width: 1280, height: 800 });
    await login(c.page, 'yilmaz');
    await go(c.page, '/exercises');
    await c.page.getByRole('button', { name: /Vorschläge/ }).or(c.page.getByRole('tab', { name: /Vorschläge/ })).first().click();
    await c.page.waitForTimeout(2500);
    await c.page.getByRole('button', { name: /^Prüfen/ }).first().click();
    await c.page.waitForTimeout(2500);
    await snap(c.page, 'tour-proposal', dialog(c.page));
    await c.ctx.close();
  }
}

/** Detail screenshots for the user guide (docs/screenshots/guide/). Saved as guide-<name>.png. */
async function guide() {
  const G = ['score', 'ai-prompt', 'compile-error', 'exam-exercises', 'exam-export', 'backup', 'help', 'settings-storage', 'settings-mc', 'settings-packages', 'security', 'borderline', 'grading-parts'];
  if (!G.some((n) => want('guide-' + n))) return;
  const g = (n) => want('guide-' + n);
  const { ctx, page } = await open({ profile: 'berger' });
  await login(page, 'berger');
  if (g('score')) {
    const ed = await editExercise(page, 'Bubblesort nachvollziehen');
    await ed.getByRole('button', { name: /Punkte & Aufbau/ }).click();
    await page.waitForTimeout(1500);
    await snap(page, 'guide-score', dialog(page));
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
  }
  if (g('ai-prompt')) {
    const ed = await editExercise(page, 'Bubblesort nachvollziehen');
    await ed.getByRole('button', { name: /KI-Prompt erstellen/ }).click();
    await page.waitForTimeout(1500);
    await snap(page, 'guide-ai-prompt', dialog(page));
    await page.keyboard.press('Escape');
  }
  if (g('compile-error')) {
    // An unknown macro in an unsaved edit; the dialog is closed without saving.
    const ed = await editExercise(page, 'Caesar-Verschlüsselung');
    await ed.locator('.cm-content').first().click();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText('\n\\Lsungsfeld{3}');
    await ed.getByRole('button', { name: /Live-Vorschau PDF/ }).click();
    await page.getByText(/Wahrscheinliche Ursache/).first().waitFor({ timeout: 900000 });
    await page.waitForTimeout(3000);
    await shot(page, 'guide-compile-error');
  }
  if (g('exam-exercises')) {
    await go(page, `/exam/${ids['10b']}/content`, 6000);
    await shot(page, 'guide-exam-exercises');
  }
  if (g('exam-export')) {
    await go(page, `/exam/${ids['10b']}/export`, 5000);
    await snap(page, 'guide-exam-export', main(page), 0);
  }
  if (g('backup')) {
    await go(page, '/');
    await page.getByRole('button', { name: /^Arbeitsbereich$/ }).click();
    await page.waitForTimeout(800);
    await page.getByText(/Arbeitsbereich sichern oder teilen/).first().click();
    await page.waitForTimeout(2000);
    await snap(page, 'guide-backup', dialog(page));
    await page.keyboard.press('Escape');
  }
  if (g('help')) {
    await go(page, `/exam/${ids['10b']}/scan`);
    await page.getByRole('button', { name: 'Hilfe öffnen' }).first().click();
    await page.waitForTimeout(2000);
    await snap(page, 'guide-help', dialog(page));
    await page.keyboard.press('Escape');
  }
  // The settings section nav scrolls the page itself; each shot clips to its section.
  await page.setViewportSize({ width: 1600, height: 1400 });
  for (const [name, link, id] of [['settings-storage', 'Globale Speicherstrategie', 'storage-policy'], ['settings-mc', 'MC-Erkennung (OMR) feinjustieren', 'omr'], ['settings-packages', 'LaTeX-Pakete', 'latex-packages'], ['security', 'Anmeldung & Sicherheit', 'security']]) {
    if (!g(name)) continue;
    await go(page, '/settings'); // NOSONAR: UI steps run in order in one browser
    await page.getByRole('link', { name: link, exact: true }).first().click(); // NOSONAR
    await page.waitForTimeout(1200); // NOSONAR
    await snap(page, 'guide-' + name, page.locator('#' + id), 4); // NOSONAR
  }
  await page.setViewportSize({ width: 1600, height: 1000 });
  if (g('grading-parts')) {
    // First booklet: part rows of Q2 in the scoring panel, score boxes filled on the scan.
    await go(page, `/exam/${ids['10b']}/grade/full`, 5000);
    await page.getByRole('link', { name: /Von Anfang an/ }).first().click();
    await page.waitForTimeout(9000);
    await pickRow(page, 'Teilaufgabe a)');
    await page.waitForTimeout(1500);
    await shot(page, 'guide-grading-parts');
  }
  if (g('borderline')) {
    await page.setViewportSize({ width: 1600, height: 1400 });
    await go(page, `/exam/${ids['10b']}/results`, 6000);
    await scrollTo(page, page.getByText(/^Plus: höchstens/), 160);
    await shot(page, 'guide-borderline');
    await page.setViewportSize({ width: 1600, height: 1000 });
  }
  await ctx.close();
}

await tour();
await teacher();
await student();
await colleague();
await onboarding();
await admin();
await guide();
