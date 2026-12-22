// Gradebook, criterion sheets and participation (0.10, issues #375, #387, #389): schemes, exams linked to the courses, imported and tapped grades, a planned and partly graded presentation, a seating plan with participation notes.
import fs from 'node:fs';
import path from 'node:path';
import { open, login, BASE, STATE, readState, writeState } from './lib.mjs';

const COURSES = readState('courses.json', {});
const EXAMS = readState('exams.json', {});
const done = readState('progress.json', {});
const flag = (k) => { done[k] = true; writeState('progress.json', done); };
const { ctx, page } = await open({ profile: 'berger' });
await login(page, 'berger');

const SCHEME = { '10b': 'Bayern Sek I', '10a': 'Bayern Sek I', '9c': 'Bayern Sek I', q12: 'Bayern Oberstufe' };

/** Grading scheme from a template, then each linked exam in its category (a Kurzarbeit or Stegreifaufgabe is a small one). */
async function scheme(key) {
  if (done[`scheme-${key}`]) return;
  await page.goto(`${BASE}/courses/${COURSES[key]}/grades`);
  await page.waitForTimeout(4000);
  const choose = page.getByRole('button', { name: 'Bewertungsschema wählen' });
  if (await choose.count()) {
    await choose.click();
    const d = page.getByRole('dialog').last();
    await d.getByText(SCHEME[key], { exact: true }).first().click();
    await d.getByRole('button', { name: 'Speichern' }).click();
    await page.waitForTimeout(3000);
  }
  const ask = page.getByRole('dialog').filter({ hasText: 'Neue Prüfungen im Kurs' });
  if (await ask.count()) {
    for (const sel of await ask.locator('select').all()) await sel.selectOption({ index: 1 }); // NOSONAR: UI steps run in order in one browser
    await ask.getByRole('button', { name: 'Speichern' }).click();
    await page.waitForTimeout(2000);
  }
  flag(`scheme-${key}`);
}

/** The exam's students are matched to the course's, so its grades show in the gradebook. */
async function linkExam(key) {
  if (done[`linked-${key}`] || !EXAMS[key]) return;
  await page.goto(`${BASE}/exam/${EXAMS[key]}/students`);
  await page.getByRole('button', { name: 'Mit Kurs abgleichen' }).click();
  const d = page.getByRole('dialog').last();
  await page.waitForTimeout(2000);
  const take = d.getByRole('button', { name: 'Übernehmen' });
  // Disabled when exam and course already agree.
  await (await take.isEnabled() ? take : d.getByRole('button', { name: 'Abbrechen' })).click();
  await d.waitFor({ state: 'hidden', timeout: 30000 });
  await page.waitForTimeout(1500);
  flag(`linked-${key}`);
}

const STUDENTS = JSON.parse(fs.readFileSync(new URL('./data/students.json', import.meta.url), 'utf8'));
const GRADES = ['1', '2+', '2', '2-', '3+', '3', '3-', '4+', '4', '4-', '5'];
/** Deterministic grade per student and column, centred on 3 with a spread like a real class. */
function grade(i, col) {
  const x = Math.sin((i + 1) * 12.9898 + col * 78.233) * 43758.5453;
  const u = x - Math.floor(x);
  return GRADES[Math.min(GRADES.length - 1, Math.floor(u * u * 0.6 * GRADES.length + u * 0.5 * GRADES.length))];
}

/** "Noten importieren": paste a table or choose a file, give every column its type (and title), import. */
async function importGrades(key, { text, file, types, titles = [], tag = key }) {
  if (done[`import-${tag}`]) return;
  await page.goto(`${BASE}/courses/${COURSES[key]}/grades`);
  await page.getByRole('button', { name: 'Noten importieren' }).click();
  const d = page.getByRole('dialog').last();
  if (file) await d.locator('input[type=file]').first().setInputFiles(file);
  else {
    await d.locator('textarea').fill(text);
    await d.getByRole('button', { name: 'Übernehmen' }).click();
  }
  await page.waitForTimeout(2500);
  const e = page.getByRole('dialog').last();
  const selects = e.locator('select').filter({ hasText: 'Art wählen' });
  for (let i = 0; i < types.length; i++) await selects.nth(i).selectOption({ label: types[i] }); // NOSONAR: UI steps run in order in one browser
  for (let i = 0; i < titles.length; i++) if (titles[i]) await e.getByRole('textbox').nth(i).fill(titles[i]); // NOSONAR
  await e.getByRole('button', { name: /Noten importieren$/ }).click();
  await e.waitFor({ state: 'hidden', timeout: 30000 });
  await page.waitForTimeout(2500);
  flag(`import-${tag}`);
}

/** Move an item into another category through its edit dialog (an import has no category column). */
async function setCategory(key, title, category) {
  if (done[`category-${key}`]) return;
  await page.goto(`${BASE}/courses/${COURSES[key]}/grades`);
  await page.waitForTimeout(4000);
  await page.locator('main th').filter({ hasText: title }).getByRole('button', { name: /Bearbeiten/ }).first().click();
  const d = page.getByRole('dialog').last();
  await d.locator('select').filter({ hasText: category }).selectOption({ label: category });
  await d.getByRole('button', { name: 'Speichern' }).click();
  await d.waitFor({ state: 'hidden' });
  await page.waitForTimeout(2000);
  flag(`category-${key}`);
}

/** One-tap entry in the class list: a new direct grade of the given type, graded for the first `count` students only, so it stays open. */
async function tapGrades(key, type, count) {
  if (done[`tap-${key}`]) return;
  await page.goto(`${BASE}/courses/${COURSES[key]}/grades`);
  await page.getByRole('button', { name: 'Neue Note' }).first().click();
  await page.getByRole('dialog').last().getByRole('button', { name: type }).first().click();
  const d = page.getByRole('dialog').filter({ hasText: 'Noten eintragen' });
  await d.waitFor();
  // A rerun continues the column an interrupted run started (it is saved with its first grade).
  const sel = d.locator('select').first();
  const first = await sel.evaluate((el, t) => [...el.options].find((o) => o.text.startsWith(t))?.value, type);
  if (first) await sel.selectOption(first);
  await page.waitForTimeout(1500);
  for (const [i, s] of STUDENTS[key].slice(0, count).entries()) {
    const g = grade(i, 9);
    const row = d.locator('li').filter({ has: page.getByText(s.name, { exact: true }) });
    await row.getByRole('button', { name: g[0], exact: true }).click(); // NOSONAR: UI steps run in order in one browser
    if (g[1]) await row.getByRole('button', { name: g[1] === '+' ? 'Tendenz plus' : 'Tendenz minus' }).click(); // NOSONAR
    await page.waitForTimeout(400); // NOSONAR
  }
  await page.waitForTimeout(2000);
  await d.getByRole('button', { name: /Schließen|Close/ }).first().click().catch(() => page.keyboard.press('Escape'));
  flag(`tap-${key}`);
}

/** A Mebis grading worksheet (CSV download of an assignment) for 10a's project, invented names only. */
function mebisSheet() {
  const file = path.join(STATE, 'mebis-bewertung-10a.csv');
  const rows = STUDENTS['10a'].map((s, i) => {
    const [last, first] = s.name.split(', ');
    const g = Math.min(5, Math.max(1, Math.round(1 + ((i * 37) % 9) / 2)));
    const fb = ['Sauber strukturiert', 'Gute Navigation', 'Quellen fehlen', 'Kreative Gestaltung', ''][i % 5];
    return `Teilnehmer/in${7100000 + i},"${first} ${last}",${s.email},"Abgegeben","${g},00","6,00","${fb}"`;
  });
  fs.writeFileSync(file, ['Identifier,"Vollständiger Name",E-Mail-Adresse,Status,Bewertung,"Bestmögliche Bewertung","Feedback als Kommentar"', ...rows].join('\n'));
  return file;
}

const table10b = ['Name;Abfrage;Notiz;Praktische Arbeit', ...STUDENTS['10b'].map((s, i) => `${s.name};${grade(i, 1)};${i % 6 === 0 ? 'sicher erklärt' : ''};${grade(i, 2)}`)].join('\n');

const crit = (id, title, description, levelTexts, extra = {}) => ({ id, kind: 'criterion', title, description, levelTexts, ...extra });
const SHEETS = [
  {
    name: 'Referat Informatik',
    content: {
      mode: 'points',
      levels: [0, 1, 2, 3],
      intro: 'Bewertet nach dem Vortrag; Inhalt gilt für die ganze Gruppe, der Vortrag für jede Person.',
      grades: [{ id: 'g1', title: 'Referat', sections: [
        { id: 's1', title: 'Inhalt', teamMode: 'commonDeviation', rows: [
          crit('c1', 'Fachliche Richtigkeit', 'Begriffe und Beispiele stimmen', ['viele Fehler', 'einige Fehler', 'kleine Ungenauigkeiten', 'fehlerfrei'], { factor: 2 }),
          crit('c2', 'Gliederung', 'Roter Faden, Einstieg und Schluss', ['keine erkennbar', 'sprunghaft', 'überwiegend klar', 'klar und schlüssig']),
          crit('c3', 'Quellen', 'Angegeben und geprüft', ['keine', 'unvollständig', 'vollständig', 'vollständig und bewertet']),
        ] },
        { id: 's2', title: 'Vortrag', teamMode: 'individual', rows: [
          crit('c4', 'Freies Sprechen', '', ['abgelesen', 'oft abgelesen', 'meist frei', 'frei und sicher']),
          crit('c5', 'Medieneinsatz', 'Folien, Demo, Tafel', ['störend', 'überladen', 'passend', 'unterstützt den Vortrag']),
          crit('c6', 'Zeitrahmen (10 min)', '', ['weit daneben', 'deutlich daneben', 'knapp daneben', 'eingehalten']),
          { id: 'r1', kind: 'comment', title: 'Rückmeldung' },
        ] },
      ] }],
    },
  },
  {
    name: 'Programmierprojekt',
    content: {
      mode: 'grades',
      grades: [{ id: 'g1', title: 'Projekt', sections: [{ id: 's1', title: 'Kriterien', rows: [
        crit('c1', 'Funktionsumfang', 'Alle Pflichtfunktionen laufen', undefined, { weight: 2 }),
        crit('c2', 'Codequalität', 'Namen, Struktur, Kommentare'),
        crit('c3', 'Dokumentation', 'Bedienung und Entwurf beschrieben'),
        crit('c4', 'Präsentation', 'Demo und Fragen', undefined, { teamMode: 'individual' }),
      ] }] }],
    },
  },
];

/** Criterion sheets go to the server library (no student data), so the page's own session can post them. */
async function sheets() {
  if (done.sheets) return;
  for (const sh of SHEETS) {
    const r = await page.request.post(`${BASE}/api/v1/criterion-sheets`, { data: { id: crypto.randomUUID(), ...sh } }); // NOSONAR: one request after another
    if (!r.ok()) throw new Error(`criterion sheet: ${r.status()} ${await r.text()}`); // NOSONAR: UI steps run in order in one browser
  }
  flag('sheets');
}

// Q12 presentations: two days are past and graded, the rest planned.
const PLAN = [['2026-12-02', 'Sortierverfahren im Vergleich'], ['2026-12-02', 'Rekursion im Alltag'], ['2026-12-07', 'IPv6 und Adressvergabe'], ['2026-12-09', 'Normalformen in Datenbanken'], ['2026-12-14', 'Asymmetrische Verschlüsselung']];

/** New grade with a criterion sheet: Q12, "Referat / Präsentation", groups of three by list, a date and topic per group. */
async function presentation() {
  const ids = readState('sheets.json', {});
  if (!ids.q12) {
    await page.goto(`${BASE}/courses/${COURSES.q12}/grades`);
    await page.getByRole('button', { name: 'Neue Note' }).first().click();
    // The second "Referat / Präsentation" is the one under "Mit Bewertungsraster".
    await page.getByRole('dialog').last().getByRole('button', { name: 'Referat / Präsentation' }).nth(1).click();
    const d = page.getByRole('dialog').last();
    await d.getByText('Referat Informatik').click();
    await d.getByRole('button', { name: 'Weiter zum Plan' }).click();
    await page.waitForURL(/\/grades\/sheets\//);
    ids.q12 = page.url().split('/sheets/')[1].split('?')[0];
    writeState('sheets.json', ids);
  }
  if (done['plan-q12']) return ids.q12;
  await page.goto(`${BASE}/courses/${COURSES.q12}/grades/sheets/${ids.q12}?tab=plan`);
  await page.waitForTimeout(3000);
  if (!(await page.getByLabel('Gruppe 1: Datum').count())) {
    await page.getByRole('button', { name: 'Gruppen bilden' }).click();
    await page.waitForTimeout(2000);
  }
  for (const [i, [date, topic]] of PLAN.entries()) {
    await page.getByLabel(`Gruppe ${i + 1}: Datum`).fill(date); // NOSONAR: UI steps run in order in one browser
    await page.getByLabel(`Gruppe ${i + 1}: Thema`).fill(topic); // NOSONAR
    await page.waitForTimeout(800); // NOSONAR
  }
  await page.keyboard.press('Tab'); // the last field saves on blur
  await page.waitForTimeout(4000);
  flag('plan-q12');
  return ids.q12;
}

const CONTENT = ['Fachliche Richtigkeit', 'Gliederung', 'Quellen'];
const TALK = ['Freies Sprechen', 'Medieneinsatz', 'Zeitrahmen'];
const FEEDBACK = ['Sehr anschauliche Beispiele.', 'Mehr frei sprechen, weniger Text auf den Folien.', '', 'Gute Antworten auf die Fragen.'];

/** Clicks level `n` of a criterion: the first button after its title whose text starts with the level. */
async function level(title, n) {
  await page.getByText(title).first().locator(`xpath=following::button[starts-with(normalize-space(.), '${n}')][1]`).click();
  await page.waitForTimeout(300);
}

/** "Bewerten": groups 1 and 2 (past) completely, group 3 (today) only its content, so the tab opens on work in progress. */
async function gradeTalks(sheetId) { // NOSONAR: a linear list of UI steps
  if (done['talks-q12']) return;
  await page.goto(`${BASE}/courses/${COURSES.q12}/grades/sheets/${sheetId}?tab=grade`);
  await page.waitForTimeout(3000);
  const groups = [[3, 2, 2], [2, 3, 1], [3, 3, 2]];
  for (const [g, scores] of groups.entries()) {
    await page.getByText(`Gruppe ${g + 1}`, { exact: true }).first().click().catch(() => page.locator('main').getByText(PLAN[g][1]).first().click()); // NOSONAR: UI steps run in order in one browser
    await page.waitForTimeout(800); // NOSONAR
    for (const [i, c] of CONTENT.entries()) await level(c, scores[i]); // NOSONAR
    if (g === 2) break;
    // "Gruppen bilden" by list: threes in alphabetical order.
    const members = STUDENTS.q12.map((x) => x.name).sort((x, y) => x.localeCompare(y, 'de')).slice(g * 3, g * 3 + 3);
    for (const [m, name] of members.entries()) {
      await page.locator('main').getByText(name, { exact: true }).first().click(); // NOSONAR
      await page.waitForTimeout(800); // NOSONAR
      for (const [i, c] of TALK.entries()) await level(c, Math.max(1, 3 - ((m + i + g) % 3 === 0 ? 1 : 0) - (m === 2 && i === 0 ? 1 : 0))); // NOSONAR
      const fb = FEEDBACK[(g * 3 + m) % FEEDBACK.length];
      if (fb) await page.getByRole('textbox', { name: /Rückmeldung/ }).first().fill(fb); // NOSONAR
      await page.waitForTimeout(800); // NOSONAR
    }
  }
  await page.waitForTimeout(2000);
  flag('talks-q12');
}

const P9C = () => `${BASE}/courses/${COURSES['9c']}/participation`;
/** The page opens on the seating plan once one exists; the seeding works on the class list. */
async function toList() {
  const list = page.getByRole('button', { name: 'Liste', exact: true }).first();
  if (await list.count()) { await list.click(); await page.waitForTimeout(1500); }
}
const LESSONS = ['2026-10-13', '2026-10-20', '2026-10-27', '2026-11-10', '2026-11-17', '2026-11-24', '2026-12-01', '2026-12-07'];
const SYMBOLS = ['+', '+', 'o', '+', '-', 'o', '+', 'o', '-', '+'];
const COMMENTS = ['Gute Idee zur Lösung von Aufgabe 3', 'Hausaufgabe vorgestellt', 'Abgelenkt, mehrfach erinnert'];

/** Group tables of four in an 8 × 5 room, the class seated in list order. */
async function seating(names) {
  if (done['seating-9c']) return;
  await page.goto(P9C());
  await page.waitForTimeout(5000);
  await page.getByRole('button', { name: 'Sitzpläne', exact: true }).click();
  const d = page.getByRole('dialog').last();
  await d.getByText('Sitzpläne').first().waitFor();
  const cols = d.locator('input[type=number]').first();
  await cols.fill('8');
  await cols.press('Tab');
  await page.waitForTimeout(500);
  const cells = [];
  for (const r of [1, 2, 4, 5]) for (const c of [1, 2, 4, 5, 7, 8]) cells.push(`Reihe ${r}, Spalte ${c}`);
  for (const n of cells) {
    const b = d.getByRole('button', { name: n, exact: true });
    if ((await b.getAttribute('aria-pressed')) !== 'true') await b.click(); // NOSONAR: UI steps run in order in one browser
  }
  await d.getByRole('button', { name: 'Plätze' }).click();
  await page.waitForTimeout(800);
  // Seats run table by table so neighbours in the list share a table.
  const order = [];
  for (const [r0, c0] of [[1, 1], [1, 4], [1, 7], [4, 1], [4, 4], [4, 7]]) for (const [dr, dc] of [[0, 0], [0, 1], [1, 0], [1, 1]]) order.push(`Reihe ${r0 + dr}, Spalte ${c0 + dc}`);
  for (const [i, name] of names.entries()) {
    await d.getByRole('button', { name, exact: true }).click(); // NOSONAR: UI steps run in order in one browser
    await d.getByRole('button', { name: new RegExp(String.raw`^${order[i]}\b`) }).first().click(); // NOSONAR: UI steps run in order in one browser
    await page.waitForTimeout(300); // NOSONAR: UI steps run in order in one browser
  }
  await page.waitForTimeout(2500);
  await d.getByRole('button', { name: 'Schließen' }).click();
  flag('seating-9c');
}

/** Every course logs only +, o and −: 1, 3 and 5 in Sek I (the app's own example), 14, 8 and 2 points in Q12; the teacher chooses symbols and values. */
const WORTH = { '10b': ['1', '3', '5'], '10a': ['1', '3', '5'], '9c': ['1', '3', '5'], q12: ['14', '8', '2'] };
async function symbols(key) {
  if (done[`symbols-${key}`] || !COURSES[key]) return;
  await page.goto(`${BASE}/courses/${COURSES[key]}/participation`);
  await page.waitForTimeout(5000);
  await page.getByRole('button', { name: 'Symbole und Notenvorschlag' }).first().click();
  const d = page.getByRole('dialog', { name: 'Symbole und Notenvorschlag' }); // the page itself opens as the fullscreen seating dialog
  await d.waitFor();
  await page.waitForTimeout(1500);
  for (const drop of ['--', '++']) {
    const inputs = d.getByLabel('Symbol', { exact: true });
    const values = await inputs.evaluateAll((els) => els.map((e) => e.value)); // NOSONAR: UI steps run in order in one browser
    const i = values.indexOf(drop);
    if (i >= 0) await d.getByRole('button', { name: 'Symbol entfernen' }).nth(i).click(); // NOSONAR: UI steps run in order in one browser
  }
  const [plus, zero, minus] = WORTH[key];
  const worth = { '+': plus, o: zero, '-': minus };
  const list = await d.getByLabel('Symbol', { exact: true }).evaluateAll((els) => els.map((e) => e.value));
  for (const [i, sym] of list.entries()) if (worth[sym]) await d.getByLabel('Wert', { exact: true }).nth(i).fill(worth[sym]); // NOSONAR: UI steps run in order in one browser
  await d.getByRole('button', { name: 'Speichern' }).click();
  await d.waitFor({ state: 'hidden' });
  flag(`symbols-${key}`);
}

/** A participation period and notes over eight lessons, so every row shows a suggestion. */
async function participation() { // NOSONAR: a linear list of UI steps
  for (const key of Object.keys(WORTH)) await symbols(key); // NOSONAR: UI steps run in order in one browser
  await page.goto(P9C());
  await page.waitForTimeout(5000);
  await toList();
  if (!(await page.getByLabel('Zeitraum').count())) {
    await page.getByRole('button', { name: 'Neuer Zeitraum' }).click();
    await page.waitForTimeout(3000);
  }
  const names = await page.getByRole('button', { name: /^Protokoll von / }).evaluateAll((b) => b.map((x) => x.getAttribute('aria-label').replace('Protokoll von ', '')));
  if (!names.length) throw new Error('9c class list not found');
  if (!done['notes-9c']) {
    for (const [l, date] of LESSONS.entries()) {
      await page.getByLabel('Unterrichtsdatum').fill(date); // NOSONAR: UI steps run in order in one browser
      await page.waitForTimeout(800); // NOSONAR: UI steps run in order in one browser
      for (const [i, name] of names.entries()) {
        if ((i * 7 + l * 3) % 5 > 2 && i % 4 !== 1) continue; // about half the class speaks up per lesson
        await page.getByRole('button', { name: new RegExp(`^${name}, Einträge`) }).click(); // NOSONAR: UI steps run in order in one browser
        const d = page.getByRole('dialog').last();
        await d.getByText(/^Eintrag für /).waitFor(); // NOSONAR: UI steps run in order in one browser
        const sym = SYMBOLS[(i * 3 + l * 5) % SYMBOLS.length];
        if ((i + l) % 9 === 0) {
          await d.locator('textarea').fill(COMMENTS[(i + l) % COMMENTS.length]); // NOSONAR: UI steps run in order in one browser
          await d.getByRole('button', { name: sym, exact: true }).click(); // NOSONAR: UI steps run in order in one browser
          await d.getByRole('button', { name: 'Speichern' }).click(); // NOSONAR: UI steps run in order in one browser
        } else {
          await d.getByRole('button', { name: sym, exact: true }).click(); // NOSONAR: UI steps run in order in one browser
        }
        await d.waitFor({ state: 'hidden' }); // NOSONAR: UI steps run in order in one browser
        await page.waitForTimeout(400); // NOSONAR: UI steps run in order in one browser
      }
    }
    flag('notes-9c');
  }
  await seating(names);
  if (!done['takeover-9c']) {
    // Three suggestions taken over; the rest stay open, as mid-term.
    await page.goto(P9C());
    await page.waitForTimeout(5000);
    await toList();
    for (const name of names.slice(0, 3)) {
      const row = page.locator('li').filter({ has: page.getByText(name, { exact: true }) });
      const sel = row.locator('select');
      const opt = await sel.locator('option').evaluateAll((o) => o.map((x) => x.value).find(Boolean)); // NOSONAR: UI steps run in order in one browser
      await sel.selectOption(opt); // NOSONAR: UI steps run in order in one browser
      await page.waitForTimeout(1500); // NOSONAR: UI steps run in order in one browser
    }
    flag('takeover-9c');
  }
}

/** Two late writers in 10a: course and exam take them in, then their problem scans (tilted, split, no sticker) are uploaded unresolved. */
async function lateScans() {
  if (done['late-10a']) return;
  const rows = STUDENTS['10a'];
  await page.goto(`${BASE}/courses/${COURSES['10a']}`);
  await page.waitForTimeout(5000);
  if (!(await page.getByText(`Schüler:innen (${rows.length})`).count())) {
    const csv = path.join(STATE, 'mebis-10a.csv');
    const lines = rows.map((s) => { const [last, first] = s.name.split(', '); return `${first};${last};Teilnehmer/in${s.id};${s.email}`; });
    fs.writeFileSync(csv, ['Vorname;Nachname;ID;E-Mail-Adresse', ...lines].join('\n'));
    await page.locator('main input[type=file]').first().setInputFiles(csv);
    await page.getByText(/ neu, \d{1,4} aktualisiert/).waitFor();
    await page.getByRole('button', { name: /^Übernehmen$/ }).last().click();
    await page.getByText(`Schüler:innen (${rows.length})`).waitFor({ timeout: 30000 });
  }
  done['linked-10a'] = false;
  await linkExam('10a');
  await page.goto(`${BASE}/exam/${EXAMS['10a']}/scan`);
  await page.waitForTimeout(8000);
  for (const n of [1, 2, 3]) {
    await page.locator('#scanFiles').setInputFiles(path.join(STATE, `scan-10a-late-${n}.pdf`)); // NOSONAR: UI steps run in order in one browser
    await page.getByText(/Fertig!/).last().waitFor({ timeout: 300000 }); // NOSONAR: UI steps run in order in one browser
    await page.waitForTimeout(4000); // NOSONAR: UI steps run in order in one browser
    await page.keyboard.press('Escape'); // NOSONAR: UI steps run in order in one browser
    await page.waitForTimeout(1000); // NOSONAR: UI steps run in order in one browser
  }
  flag('late-10a');
}

/** Q12 prints in 12 pt (issue #402); the layout step saves on its own. */
async function fontSize() {
  if (done['font-q12']) return;
  await page.goto(`${BASE}/exam/${EXAMS.q12}/layout`);
  await page.waitForTimeout(5000);
  const twelve = page.getByRole('radio', { name: /12 pt/ });
  if (!(await twelve.isChecked())) {
    await page.getByText('12 pt', { exact: true }).first().click();
    await page.getByText('Gespeichert').first().waitFor({ timeout: 30000 });
  }
  flag('font-q12');
}

const step = process.argv[2];
for (const key of Object.keys(SCHEME)) {
  if (step && step !== 'scheme') break;
  await linkExam(key); // NOSONAR: UI steps run in order in one browser
  await scheme(key); // NOSONAR: UI steps run in order in one browser
}
if (!step || step === 'sheets') await sheets();
if (!step || step === 'sheets') await gradeTalks(await presentation());
if (!step || step === 'grades') {
  await importGrades('10b', { text: table10b, types: ['Abfrage / Rechenschaftsablage', 'Praktische Leistung'] });
  await importGrades('10a', { file: mebisSheet(), types: ['Projektarbeit'], titles: ['Website-Projekt'] });
  await tapGrades('10b', 'Abfrage / Rechenschaftsablage', 15);
  // A Schulaufgabe written on paper outside Examance: the large category, weighted 2 : 1.
  const sa = ['Name;Schulaufgabe 1', ...STUDENTS['10b'].map((s, i) => `${s.name};${grade(i, 4)}`)].join('\n');
  await importGrades('10b', { text: sa, types: ['Andere'], titles: ['Schulaufgabe 1'], tag: '10b-sa' });
  await setCategory('10b', 'Schulaufgabe 1', 'Große Leistungsnachweise');
}
if (!step || step === 'participation') await participation();
if (!step || step === 'scans') await lateScans();
if (!step || step === 'font') await fontSize();
await ctx.close();
