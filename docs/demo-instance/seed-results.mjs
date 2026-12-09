// Import the synthetic scans, grade every booklet from the plan written by mkscans.py,
// annotate one showcase booklet, and enter the paper-graded class via the Excel paste import.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { open, login, BASE, STATE, readState, writeState, openBooklet, enterScore, pickRow, settleSave, pastePoints, solution } from './lib.mjs';

const ids = readState('exams.json', {});
const done = readState('progress.json', {});
const PY = process.env.DEMO_PYTHON || 'python3';
const { ctx, page } = await open({ profile: 'berger' });
await login(page, 'berger');

async function scanKey(key) {
  if (done[`scanned-${key}`]) return;
  await page.goto(`${BASE}/exam/${ids[key]}/scan`);
  await page.waitForTimeout(8000);
  await page.locator('#scanFiles').setInputFiles(path.join(STATE, `scan-${key}.pdf`));
  await page.getByText(/Fertig!/).waitFor({ timeout: 900000 });
  await page.waitForTimeout(3000);
  console.log('scanned', key, await page.getByText(/Eingelesene Scans \(\d+\)/).innerText());
  done[`scanned-${key}`] = true;
  writeState('progress.json', done);
}

for (const key of ['10b', '10a']) {
  await scanKey(key); // NOSONAR: UI steps run in order in one browser
}

// The MC group is listed first (1 a-c), so the plan's free exercises q1-q3 are rows 2-4 on the grade page.
const LABEL = { q1: '2', q2: '3', q3: '4' };
const pick = (q) => pickRow(page, q);
const fillScore = (label, value) => enterScore(page, label, value);

async function gradeBooklet(key, subId, entry) {
  await page.goto(`${BASE}/exam/${ids[key]}/grade?submissionId=${subId}`);
  await page.waitForTimeout(6000);
  for (const [q, v] of Object.entries(entry.scores)) {
    // An exercise with parts is graded part by part; its own field follows from the parts.
    const parts = entry.parts?.[q];
    const cells = parts ? Object.entries(parts).map(([l, p]) => [`Teilaufgabe ${l})`, p]) : [[LABEL[q], v]];
    for (const [label, value] of cells) {
      await enterScore(page, label, value); // NOSONAR: UI steps run in order in one browser
    }
  }
  await settleSave(page);
}

async function gradeKey(key) {
  if (done[`graded-${key}`]) return;
  const plan = JSON.parse(fs.readFileSync(path.join(STATE, `plan-${key}.json`), 'utf8'));
  const byName = Object.fromEntries(Object.values(plan).map((p) => [p.name, p]));
  // Booklets are found by their course student (the scan list's name): the grade page shows only the exam-keyed pseudonym (issue #177).
  await page.goto(`${BASE}/exam/${ids[key]}/scan`);
  await page.waitForTimeout(8000);
  const subs = await page.locator('tr:has(td[title^="Abgabe-ID: "])').evaluateAll((trs) => trs.map((tr) => {
    const td = [...tr.querySelectorAll('td')];
    return [td[0].title.replace('Abgabe-ID: ', ''), td[2].innerText.trim()];
  }));
  for (const [subId, name] of subs) {
    const entry = byName[name];
    if (!entry) throw new Error(`booklet of ${name}: not in plan`);
    await gradeBooklet(key, subId, entry); // NOSONAR: UI steps run in order in one browser
  }
  console.log('graded', key, subs.length);
  done[`graded-${key}`] = true;
  writeState('progress.json', done);
}

for (const key of ['10b', '10a']) {
  await gradeKey(key); // NOSONAR: UI steps run in order in one browser
}

if (!done.annotated) {
  // Showcase booklet F7A9BG (plan Q2 parts 1.5 + 1): teacher stamps beside its Q2 answers that add up to the plan.
  // Positions are page fractions from the compiled exam (where mkscans.py wrote the handwriting), clicked on the rendered page.
  const show = Object.values(JSON.parse(fs.readFileSync(path.join(STATE, 'plan-10b.json'), 'utf8'))).find((p) => p.code === 'F7A9BG');
  const [a1, a2, b1, b2] = JSON.parse(execFileSync(PY, ['-I', '-c', String.raw`
import json, sys, pymupdf
page = pymupdf.open(sys.argv[1])[0]
def first_line(text):
    y = next(b[3] + 6 for b in page.get_text("blocks") if text in b[4].replace("\n", " "))
    return [(y + 9) / page.rect.height, (y + 26) / page.rect.height]
print(json.dumps(first_line("Wandle die Dezimalzahl") + first_line("in eine Hexadezimalzahl um")))
`, path.join(STATE, 'exam-10b.pdf')], { encoding: 'utf8' }));
  await openBooklet(page, ids['10b'], 'F7A9BG');
  await solution(page, false);
  await page.getByRole('button', { name: /^Löschen$/ }).first().click(); // clears earlier marks; the MC readings are not marks
  await page.waitForTimeout(800);
  const sheet = page.locator('[data-page="1"]');
  const stamp = async (part, tool, fx, fy) => {
    await pick(`Teilaufgabe ${part})`);
    await page.getByRole('button', { name: tool }).first().click();
    const box = await sheet.boundingBox();
    await page.mouse.click(box.x + fx * box.width, box.y + fy * box.height);
    await page.waitForTimeout(400);
  };
  await stamp('a', /^(\+1\.0|\+1,0)/, 0.40, a1);
  await stamp('a', /^(\+0\.5|\+0,5|½)/, 0.40, a2);
  await stamp('b', /^(\+1\.0|\+1,0)/, 0.40, b1);
  await stamp('b', /Fehlt/, 0.47, b1);
  await stamp('b', /^\?(\s*\?)?$/, 0.62, b2);
  // Stamps rewrite the scores they touch; type the planned ones of the other exercises again.
  for (const [q, v] of Object.entries({ 3: show.scores.q2, 4: show.scores.q3 })) { await fillScore(q, v); } // NOSONAR: UI steps run in order in one browser
  await pick('Teilaufgabe a)');
  await settleSave(page);
  done.annotated = true;
  writeState('progress.json', done);
}

if (!done.paper) {
  // 9c was graded on paper: names, IDs and points pasted from a spreadsheet; the course's students are matched by ID.
  await pastePoints(page, ids['9c'], path.join(STATE, 'paper-9c.tsv'));
  done.paper = true;
  writeState('progress.json', done);
}
await ctx.close();
