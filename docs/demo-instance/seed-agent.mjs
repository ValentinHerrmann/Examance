// AI suggestions through the real connector (issue #361): create an agent token in Settings, clear exercise 4 on a few
// 10a booklets, then let a scripted "agent" mark them over MCP (orange marks + point suggestion + reason) for the teacher to confirm.
// Usage: node seed-agent.mjs [probe]   ("probe" prints the scan layout of the first booklet and stops)
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { open, login, BASE, ROOT, STATE, ACCOUNTS, readState, writeState, openBooklet, scoreRow, settleSave } from './lib.mjs';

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

async function createToken() {
  const file = path.join(STATE, 'agent-token');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const { ctx, page } = await open({ profile: 'berger' });
  await login(page, 'berger');
  await page.goto(BASE + '/settings');
  await page.waitForTimeout(3000);
  await page.getByRole('link', { name: /KI-Agenten/ }).first().click();
  await page.getByRole('button', { name: /Neuer Zugang/ }).first().click();
  const d = page.getByRole('dialog').last();
  await d.getByLabel(/^Name/).fill('LM Studio auf dem Schul-Laptop');
  await d.locator('select').selectOption({ label: '30 Tage' });
  // Every permission; the local-AI confirmation appears once a student-data permission is ticked.
  for (let round = 0; round < 3; round++) {
    const boxes = d.locator('input[type=checkbox]:not(:checked):not(:disabled)');
    const n = await boxes.count();
    for (let i = 0; i < n; i++) await boxes.first().check(); // NOSONAR: UI steps run in order in one browser
  }
  await d.locator('input[type=password]').fill(ACCOUNTS.berger.password);
  await d.getByRole('button', { name: /Zugang erstellen/ }).click();
  // The new token is shown once, in a read-only textarea above the ready-made connector commands.
  await d.getByText('Zugang erstellt').waitFor({ timeout: 30000 });
  const value = (await d.locator('textarea').first().inputValue()).trim();
  if (!value.startsWith('exa_')) throw new Error('no agent token shown');
  fs.writeFileSync(file, value, { mode: 0o600 });
  await d.getByRole('button', { name: /^Fertig$/ }).click();
  await ctx.close();
  return value;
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
  done['agent-cleared'] = true;
  writeState('progress.json', done);
  await ctx.close();
}

/** Minimal MCP client over the connector's stdio (newline-delimited JSON-RPC). */
function connector(token) {
  const proc = spawn(process.execPath, [path.join(ROOT, 'frontend/static/agent/examance-mcp.mjs'), '--allow-student-data'], {
    env: { ...process.env, EXAMANCE_URL: BASE, EXAMANCE_API_URL: BASE, EXAMANCE_TOKEN: token },
    stdio: ['pipe', 'pipe', 'inherit'],
  });
  let buf = '';
  let next = 1;
  const waiting = new Map();
  proc.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i);
      buf = buf.slice(i + 1);
      if (!line.trim()) continue;
      const msg = JSON.parse(line);
      waiting.get(msg.id)?.(msg);
      waiting.delete(msg.id);
    }
  });
  const send = (method, params) => new Promise((resolve, reject) => {
    const id = next++;
    waiting.set(id, (m) => (m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result)));
    proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
  });
  const call = async (name, args) => {
    const r = await send('tools/call', { name, arguments: args });
    const text = r.content?.map((c) => c.text ?? '').join('\n') ?? '';
    if (r.isError) throw new Error(`${name}: ${text}`);
    try { return JSON.parse(text); } catch { return text; }
  };
  return {
    async init() {
      await send('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'demo-seed', version: '1' } });
      proc.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n');
    },
    call,
    close: () => proc.kill(),
  };
}

const token = await createToken();
await clearForAgent();
const mcp = connector(token);
await mcp.init();
const results = await mcp.call('results_get', { exam_id: ids['10a'] });
fs.writeFileSync(path.join(STATE, 'agent-results.json'), JSON.stringify(results, null, 1));
if (process.argv[2] === 'probe') {
  const exam = await mcp.call('exam_get', { exam_id: ids['10a'] });
  fs.writeFileSync(path.join(STATE, 'agent-exam.json'), JSON.stringify(exam, null, 1));
  const sub = (results.submissions ?? results)[0];
  const layout = await mcp.call('scan_layout', { exam_id: ids['10a'], submission_id: sub.submission_id ?? sub.id });
  fs.writeFileSync(path.join(STATE, 'agent-layout.json'), JSON.stringify(layout, null, 1));
  console.log('probe written to .state/agent-*.json');
  mcp.close();
  process.exit(0);
}
mcp.close();
