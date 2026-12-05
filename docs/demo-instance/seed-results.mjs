// Import the synthetic scans, grade every booklet from the plan written by mkscans.py,
// annotate one showcase booklet, and enter the paper-graded class via the Excel paste import.
import fs from 'node:fs';
import path from 'node:path';
import { open, login, shot, BASE, STATE, readState, writeState, openBooklet, enterScore, pickRow, settleSave, pastePoints } from './lib.mjs';

const ids = readState('exams.json', {});
const done = readState('progress.json', {});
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
  // Showcase booklet F7A9BG (plan Q2 parts 1.5 + 1, Q3 2.5, Q4 1): stamps on its Q2 answers (page 1, below the MC group) that add up to the plan.
  const show = Object.values(JSON.parse(fs.readFileSync(path.join(STATE, 'plan-10b.json'), 'utf8'))).find((p) => p.code === 'F7A9BG');
  await openBooklet(page, ids['10b'], 'F7A9BG');
  const tool = async (n) => { await page.getByRole('button', { name: n }).first().click(); await page.waitForTimeout(300); };
  const at = async (x, y) => { await page.mouse.click(x, y); await page.waitForTimeout(400); };
  await pick('Teilaufgabe a)');
  await tool(/^(\+1\.0|\+1,0)/); await at(520, 598);
  await tool(/^(\+0\.5|\+0,5|½)/); await at(470, 617);
  await pick('Teilaufgabe b)');
  await tool(/^(\+1\.0|\+1,0)/); await at(515, 712);
  await tool(/Fehlt/); await at(440, 731);
  // Stamps rewrite the scores they touch; type the planned ones again.
  const planned = { 'Teilaufgabe a)': show.parts.q1.a, 'Teilaufgabe b)': show.parts.q1.b, 3: show.scores.q2, 4: show.scores.q3 };
  for (const [q, v] of Object.entries(planned)) { await fillScore(q, v); } // NOSONAR: UI steps run in order in one browser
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
