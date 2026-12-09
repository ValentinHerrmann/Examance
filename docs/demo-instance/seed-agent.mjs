// AI suggestions through the real connector (issue #361): create an agent token in Settings, clear exercise 4 on a few
// 10a booklets, then let a scripted "agent" mark them over MCP (orange marks + point suggestion + reason) for the teacher to confirm.
// Usage: node seed-agent.mjs [probe]   ("probe" prints the scan layout of the first booklet and stops)
import fs from 'node:fs';
import path from 'node:path';
import { open, login, BASE, STATE, readState, writeState, openBooklet, scoreRow, settleSave, connector, createToken } from './lib.mjs';

const ids = readState('exams.json', {});
const done = readState('progress.json', {});
const PLAN = readState('plan-10a.json', {});
// Booklets of 10a whose SQL exercise (row 4, plan q3, 3 points) the agent marks; scores from the plan.
const AGENT_CODES = readState('agent-codes.json', null) ?? pickCodes();

function pickCodes() {
  const entries = [...new Map(Object.values(PLAN).map((p) => [p.code, p])).values()].sort((a, b) => a.name.localeCompare(b.name));
  const codes = entries.slice(-6).map((p) => p.code);
  writeState('agent-codes.json', codes);
  return codes;
}

/** Teacher clears exercise 4 on the agent's booklets, so their points are open for a suggestion. */
async function clearForAgent() {
  if (done['agent-cleared']) return;
  const { ctx, page } = await open({ profile: 'berger' });
  await login(page, 'berger');
  for (const code of AGENT_CODES) {
    await openBooklet(page, ids['10a'], code, 9000, '10a'); // NOSONAR: UI steps run in order in one browser
    await (await scoreRow(page, '4')).getByRole('button', { name: /Als unkorrigiert zurücksetzen/ }).click(); // NOSONAR: UI steps run in order in one browser
    await settleSave(page); // NOSONAR: UI steps run in order in one browser
  }
  // The resets went to the trash; purge them so the trash shows only the deleted exam.
  await page.goto(BASE + '/trash');
  await page.waitForTimeout(4000);
  const first = page.locator('main').getByText(/^Punkte von /).first();
  while (await first.count()) { // NOSONAR: UI steps run in order in one browser
    // Newest first: the first entry's button purges a score reset, never the exam listed below them.
    await page.getByRole('button', { name: /Endgültig löschen/ }).first().click(); // NOSONAR: UI steps run in order in one browser
    await page.getByRole('alertdialog').or(page.getByRole('dialog')).getByRole('button', { name: 'Endgültig löschen' }).click(); // NOSONAR
    await page.waitForTimeout(1500); // NOSONAR
  }
  done['agent-cleared'] = true;
  writeState('progress.json', done);
  await ctx.close();
}

const token = await createToken();
await clearForAgent();
const mcp = connector(token);
await mcp.init();
// The agent's booklets by student name (results_list names them with students:read).
const NAMES = new Set(AGENT_CODES.map((c) => Object.values(PLAN).find((p) => p.code === c).name));
const list = await mcp.call('results_list', { exam_id: ids['10a'] });
const subs = list.submissions.filter((s) => NAMES.has(s.student));
if (subs.length !== NAMES.size) throw new Error(`agent booklets: found ${subs.length} of ${NAMES.size}`);
if (process.argv[2] === 'probe') {
  const sub = subs[0];
  const probe = { list, result: await mcp.call('results_get', { exam_id: ids['10a'], submission_id: sub.submission_id }), layout: await mcp.call('scan_layout', { exam_id: ids['10a'], submission_id: sub.submission_id }) };
  fs.writeFileSync(path.join(STATE, 'agent-probe.json'), JSON.stringify(probe, null, 1));
  console.log('probe written to .state/agent-probe.json');
  mcp.close();
  process.exit(0);
}

// Marks per planned score on the SQL answer (page 2, written from x≈0.07 in lines 28 pt apart below the prompt):
// expected answer: SELECT/FROM 1 P, WHERE klasse = '10b' 1 P, ORDER BY name 1 P (data/answers.json "q3").
const L1 = 0.432;
const L2 = 0.465;
const MARKS = {
  3: { marks: [{ tool: 'check_full', page: 2, x: 0.47, y: L1 }, { tool: 'check_full', page: 2, x: 0.62, y: L2 }, { tool: 'check_full', page: 2, x: 0.68, y: L2 }],
    note: "EH: SELECT name FROM Schueler ✓, WHERE klasse = '10b' ✓, ORDER BY name ✓", confidence: 'sure' },
  2.5: { marks: [{ tool: 'check_full', page: 2, x: 0.47, y: L1 }, { tool: 'check_full', page: 2, x: 0.62, y: L2 }, { tool: 'check_half', page: 2, x: 0.68, y: L2 }],
    note: "EH: SELECT name FROM Schueler ✓, WHERE klasse = '10b' ✓, ORDER BY name ½ (Sortierrichtung fehlt; laut Erwartungshorizont prüfen)", confidence: 'unsure' },
  2: { marks: [{ tool: 'check_full', page: 2, x: 0.47, y: L1 }, { tool: 'check_full', page: 2, x: 0.31, y: L2 }, { tool: 'missing', page: 2, x: 0.39, y: L2 }, { tool: 'text', page: 2, x: 0.43, y: L2, text: 'ORDER BY name' }],
    note: "EH: SELECT name FROM Schueler ✓, WHERE klasse = 10b ✓ (Anführungszeichen fehlen, nicht abgezogen), ORDER BY name ✗", confidence: 'sure' },
};

if (!done['agent-marked']) {
  for (const sub of subs) {
    const entry = Object.values(PLAN).find((p) => p.name === sub.student);
    const plan = MARKS[entry.scores.q3];
    if (!plan) throw new Error(`no marks for ${entry.scores.q3} points`);
    const result = await mcp.call('results_get', { exam_id: ids['10a'], submission_id: sub.submission_id }); // NOSONAR: one connector, calls in order
    const ex = result.exercises.find((e) => /SQL/.test(e.name));
    let marks = plan.marks.map((m) => ({ ...m }));
    // Move marks the connector finds on the student's writing to the clear spot it suggests, as an agent would.
    for (let round = 0; round < 3; round++) {
      const r = await mcp.call('annotations_set', { exam_id: ids['10a'], submission_id: sub.submission_id, exercise_id: ex.exercise_id, marks, confidence: plan.confidence, note: plan.note }); // NOSONAR
      const moves = (r.warnings ?? []).filter((w) => w.suggestion && w.mark_index != null);
      if (!moves.length) { console.log('agent marked', sub.student, r.points); break; }
      for (const w of moves) marks[w.mark_index] = { ...marks[w.mark_index], ...w.suggestion };
    }
  }
  // One closing remark, for the strongest of them.
  const best = subs.find((s) => s.student === 'Vogt, Tim');
  if (best) await mcp.call('remark_set', { exam_id: ids['10a'], submission_id: best.submission_id, text: 'Hervorragend!' });
  done['agent-marked'] = true;
  writeState('progress.json', done);
}
mcp.close();
