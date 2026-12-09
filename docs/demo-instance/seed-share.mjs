// Share the graded 10b exams with the students (slips, link only, objections allowed, sample solution included),
// let two students object through their result links, and answer one objection in the grading view (issue #280).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { open, login, BASE, STATE, readState, writeState, openBooklet, scoreRow, settleSave } from './lib.mjs';

const ids = readState('exams.json', {});
const done = readState('progress.json', {});
const PY = process.env.DEMO_PYTHON || 'python3';
const slips = path.join(STATE, 'slips-10b.pdf');
// Students who object (data/students.json names) and what they write per exercise row label.
const OBJECTIONS = [
  { name: 'Lang, Mia', label: /^Aufgabe 4 \(/, text: 'Ich habe ORDER BY doch dazugeschrieben, nur in die zweite Zeile. Bitte noch einmal anschauen.' },
  { name: 'Peters, Vincent', label: /^Aufgabe 3 \(/, text: 'Bei b) habe ich die zwei Schleifen begründet, das müsste doch einen Punkt geben?' },
];

if (!fs.existsSync(slips)) {
  const { ctx, page } = await open({ profile: 'berger' });
  await login(page, 'berger');
  await page.goto(`${BASE}/exam/${ids['10b']}/review`);
  await page.waitForTimeout(6000);
  await page.getByText('Zettel zum Austeilen', { exact: true }).click();
  await page.getByText('Nur der Link', { exact: true }).click();
  await page.getByLabel(/Einsprüche zulassen/).check();
  await page.getByLabel(/Musterlösung mitschicken/).check();
  await page.getByLabel(/Gültig für/).selectOption({ label: '30 Tage' });
  await page.waitForTimeout(1500);
  const [download] = await Promise.all([
    page.waitForEvent('download', { timeout: 900000 }),
    page.getByRole('button', { name: /Teilen und Zettel erstellen/ }).click(),
  ]);
  await download.saveAs(slips);
  await page.waitForTimeout(3000);
  await ctx.close();
  console.log('shared 10b');
}

// Each slip prints the exam title, the student's name and the link (wrapped over two lines).
const links = JSON.parse(execFileSync(PY, ['-I', '-c', `
import json, sys, pymupdf
out = []
for page in pymupdf.open(sys.argv[1]):
    lines = [l.strip() for l in page.get_text().splitlines()]
    for i, line in enumerate(lines):
        if '/result#' in line:
            uri = line + (lines[i + 1] if i + 1 < len(lines) and ' ' not in lines[i + 1] else '')
            name = next(lines[j + 1] for j in range(i, -1, -1) if lines[j].startswith('Kurzarbeit'))
            out.append({'uri': uri, 'name': name})
print(json.dumps(out))
`, slips], { encoding: 'utf8' }));
writeState('result-links.json', links);
console.log('links', links.length);

for (const o of OBJECTIONS) {
  const key = `objection-${o.name}`;
  if (done[key]) continue;
  const link = links.find((l) => l.name === o.name);
  if (!link) throw new Error(`no result link for ${o.name}`);
  const { ctx, page } = await open({ profile: 'student' }); // NOSONAR: UI steps run in order in one browser
  await page.goto(link.uri.replace(/^https?:\/\/[^/]+/, BASE)); // NOSONAR: UI steps run in order in one browser
  await page.waitForTimeout(12000); // NOSONAR: UI steps run in order in one browser
  // One field per exercise and part, labelled "Aufgabe 4 (2 von 3 Punkten)"; an objection already sent stays editable ("Einspruch ändern").
  for (const t of await page.locator('textarea').all()) await t.fill(''); // NOSONAR: UI steps run in order in one browser
  await page.getByRole('textbox', { name: o.label }).fill(o.text); // NOSONAR: UI steps run in order in one browser
  const send = page.getByRole('button', { name: /Einspruch (senden|einreichen|ändern)/ }).first();
  if (await send.isEnabled()) await send.click(); // disabled when the objection already reads like this // NOSONAR: UI steps run in order in one browser
  await page.waitForTimeout(3000); // NOSONAR: UI steps run in order in one browser
  await ctx.close(); // NOSONAR: UI steps run in order in one browser
  done[key] = true;
  writeState('progress.json', done);
  console.log('objection', o.name);
}

if (!done['objection-answered']) {
  // The teacher opens Peters' paper (this locks his objection), raises exercise 3 by half a point and replies; Mia's stays open.
  const { ctx, page } = await open({ profile: 'berger' });
  await login(page, 'berger');
  await openBooklet(page, ids['10b'], 'Peters, Vincent');
  await (await scoreRow(page, '3')).getByRole('button', { name: /Einspruch/ }).first().click();
  const d = page.getByRole('dialog').last();
  await d.locator('input[type=number]').fill('3.5');
  await d.locator('textarea').fill('Stimmt, die Begründung mit den zwei geschachtelten Schleifen ist richtig. Ich gebe dir dafür einen halben Punkt mehr.');
  const mail = d.getByLabel(/per E-Mail benachrichtigen/);
  if (await mail.isChecked()) await mail.uncheck();
  await d.getByRole('button', { name: /Antwort senden/ }).click();
  await d.waitFor({ state: 'hidden', timeout: 300000 });
  await settleSave(page);
  await ctx.close();
  done['objection-answered'] = true;
  writeState('progress.json', done);
  console.log('objection answered');
}
