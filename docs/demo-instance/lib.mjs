// Shared helpers for the demo-instance scripts: browser launch, sign-in (incl. TOTP), screenshots.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '../..');
export const STATE = process.env.DEMO_STATE ?? path.join(HERE, '.state');
export const BASE = process.env.DEMO_FRONTEND ?? 'http://localhost:4173';
export const SHOTS = path.join(STATE, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });

const { chromium, devices } = await import(path.join(ROOT, 'frontend/node_modules/playwright/index.mjs'));
export const ACCOUNTS = JSON.parse(fs.readFileSync(path.join(HERE, 'data/accounts.json'), 'utf8'));

export function readState(name, fallback) {
  const f = path.join(STATE, name);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : fallback;
}
export function writeState(name, value) {
  fs.writeFileSync(path.join(STATE, name), JSON.stringify(value, null, 1));
}

/** Launch a persistent profile per account (or a named *device*). Dark theme and German UI unless overridden. */
export async function open({ profile, theme = 'dark', locale = 'de', width = 1600, height = 1000, scale = 2, device } = {}) {
  // A named phone or tablet brings its own viewport, scale and touch.
  const screen = device ? { ...devices[device] } : { viewport: { width, height }, deviceScaleFactor: scale };
  delete screen.defaultBrowserType;
  const ctx = await chromium.launchPersistentContext(path.join(STATE, `profile-${profile}`), {
    executablePath: process.env.CHROMIUM_PATH || undefined,
    headless: true,
    ...screen,
    locale: locale === 'de' ? 'de-DE' : 'en-US',
    // Native date fields follow the browser's UI language, not the context locale.
    args: [`--lang=${locale === 'de' ? 'de-DE' : 'en-US'}`],
    env: { ...process.env, LANG: locale === 'de' ? 'de_DE.UTF-8' : 'en_US.UTF-8' },
  });
  await ctx.addInitScript(([t, l]) => {
    try { localStorage.setItem('bg_theme', t); localStorage.setItem('bg_locale', l); } catch {}
    // pdf.js 6 uses Map#getOrInsertComputed, missing in older bundled Chromium builds.
    for (const C of [Map, WeakMap]) {
      if (!C.prototype.getOrInsertComputed) {
        C.prototype.getOrInsertComputed = function (k, f) { if (!this.has(k)) { this.set(k, f(k)); } return this.get(k); };
        C.prototype.getOrInsert = function (k, v) { if (!this.has(k)) { this.set(k, v); } return this.get(k); };
      }
    }
  }, [theme, locale]);
  // zxing-wasm fetches its binary from a CDN; serve the bundled copy so offline sandboxes work.
  const wasm = path.join(ROOT, 'frontend/node_modules/zxing-wasm/dist/reader/zxing_reader.wasm');
  await ctx.route('https://*.jsdelivr.net/npm/zxing-wasm@*/**', (r) =>
    r.fulfill({ status: 200, contentType: 'application/wasm', headers: { 'access-control-allow-origin': '*' }, body: fs.readFileSync(wasm) }));
  const page = ctx.pages()[0] ?? (await ctx.newPage());
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
  return { ctx, page };
}

export function totp(secret, step = Math.floor(Date.now() / 30000)) {
  const alpha = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  let end = secret.length;
  while (end > 0 && secret[end - 1] === '=') end--; // a loop: the `/=+$/` regex backtracks on long runs
  for (const c of secret.slice(0, end)) bits += alpha.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g).map((b) => Number.parseInt(b, 2)));
  const ctr = Buffer.alloc(8);
  ctr.writeBigUInt64BE(BigInt(step));
  const h = crypto.createHmac('sha1', key).update(ctr).digest();
  const o = h[19] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, '0');
}

/** One pass of the sign-in dialogs (passkey skip, TOTP secret/code, setup codes); false once none is shown. */
async function loginStep(page, who, secrets) {
  // Enrollment offers a passkey first; the demo accounts use TOTP.
  const useTotp = page.getByRole('button', { name: /Authenticator-App verwenden|authenticator app instead/ });
  if ((await useTotp.count()) && (await useTotp.first().isVisible())) {
    await useTotp.first().click();
    await page.waitForTimeout(2500);
  }
  const secretEl = page.locator('code, .font-mono, [class*=mono]').filter({ hasText: /^[A-Z2-7]{16,}$/ });
  if (await secretEl.count()) { secrets[who] = { ...secrets[who], secret: (await secretEl.first().innerText()).trim() }; writeState('totp.json', secrets); }
  const code = page.getByPlaceholder('000000');
  if ((await code.count()) && (await code.first().isVisible())) {
    // A code is accepted once; wait for the next 30 s step after the last one used.
    while (Math.floor(Date.now() / 30000) <= (secrets[who]?.lastStep ?? -1)) await page.waitForTimeout(1000); // NOSONAR: sequential 30 s TOTP step wait
    const step = Math.floor(Date.now() / 30000);
    secrets[who].lastStep = step; writeState('totp.json', secrets);
    await code.first().fill(totp(secrets[who].secret, step));
    await page.keyboard.press('Enter');
    await page.waitForTimeout(3500);
    return true;
  }
  if (await page.getByText(/Codes .*sicher|codes shown here/).count()) {
    await page.getByRole('checkbox').first().check();
    await page.getByRole('button', { name: /Fertig|Done/ }).click();
    await page.waitForTimeout(3000);
    return true;
  }
  return false;
}

/**
 * Sign in on /unlock. Handles first-time TOTP enrollment (secret kept in .state), the TOTP prompt,
 * the one-time setup codes dialog and, if `mode` is given, the first-run storage-mode choice.
 */
export async function login(page, who, { mode, formDone = false } = {}) {
  const acc = ACCOUNTS[who];
  if (!formDone) {
    await page.goto(BASE + '/unlock');
    await page.waitForLoadState('networkidle');
    await page.waitForTimeout(2500);
  }
  if (!formDone && page.url().includes('/unlock')) {
    await page.getByLabel(/^(E-Mail|Email)$/).fill(acc.email);
    await page.getByLabel(/^(Passwort|Password)$/).fill(acc.password);
    await page.getByRole('button', { name: /(Verbinden|Connect)/ }).click();
    await page.waitForTimeout(5000);
  }
  const secrets = readState('totp.json', {});
  for (let i = 0; i < 12; i++) {
    if (!(await loginStep(page, who, secrets))) break; // NOSONAR: UI steps run in order in one browser
  }
  if (mode && (await page.getByText('Speicherort wählen').count())) {
    await page.getByText(mode === 'hybrid' ? 'Hybrid-Modus' : 'Alles auf dem Server').first().click();
    await page.getByRole('button', { name: /übernehmen/ }).click();
    await page.waitForTimeout(4000);
  }
}

export async function shot(page, name, opts = {}) {
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), ...opts });
  console.log('shot', name);
}

/** Screenshot *target* (a locator, default the whole window) with *pad* px around it, cut to the window. */
export async function snap(page, name, target, pad = 12) {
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
export async function scrollTo(page, locator, offset = 90) {
  await locator.first().evaluate((el, off) => {
    const main = document.querySelector('.app-main');
    main.scrollTo(0, el.getBoundingClientRect().top + main.scrollTop - off);
  }, offset);
  await page.waitForTimeout(600);
}

export async function go(page, path, wait = 4500) {
  await page.goto(BASE + path);
  await page.waitForTimeout(wait);
}

export const dialog = (page) => page.getByRole('dialog').last();

/** Replace a CodeMirror editor's content inside `scope`. */
export async function setCodeMirror(page, scope, value, index = 0) {
  const c = scope.locator('.cm-content').nth(index);
  await c.click();
  await page.keyboard.press('Control+A');
  await page.keyboard.insertText(value);
}

/** The course student whose booklet carries fallback code *code* (plan written by mkscans.py); the scan list shows the student, not the code. */
export function bookletName(key, code) {
  const plan = readState(`plan-${key}.json`, {});
  const entry = Object.values(plan).find((p) => p.code === code);
  if (!entry) throw new Error(`booklet ${code} not in plan-${key}.json`);
  return entry.name;
}

/** Open a booklet on the grade page by its printed fallback code (plan key *key*) or its student's name: the grade page shows only the exam-keyed pseudonym (issue #177). */
export async function openBooklet(page, examId, code, wait = 9000, key = '10b') {
  await page.goto(`${BASE}/exam/${examId}/scan`);
  await page.waitForTimeout(8000);
  const name = code.includes(',') ? code : bookletName(key, code);
  const row = page.locator('tr').filter({ has: page.getByRole('cell', { name, exact: true }) });
  const id = (await row.locator('td[title^="Abgabe-ID: "]').getAttribute('title')).replace('Abgabe-ID: ', '');
  await page.goto(`${BASE}/exam/${examId}/grade?submissionId=${id}`);
  await page.waitForTimeout(wait);
}

/** A score row of the grading view by its label: an exercise number ("3") or a part ("Teilaufgabe a)"); rows read e.g. "3 /5". */
export async function scoreRow(page, label) {
  const rows = page.locator('div[role=button]').filter({ has: page.locator('input[type=number]') });
  await rows.first().waitFor({ timeout: 30000 });
  const texts = await rows.evaluateAll((els) => els.map((e) => e.innerText.trim().split(/\s+/)));
  const want = label.split(/\s+/);
  const i = texts.findIndex((t) => want.every((w, k) => t[k] === w));
  if (i < 0) throw new Error(`no score row "${label}"`);
  return rows.nth(i);
}

/** Type a score into a row; the grade page saves itself (autosave, 3 s). */
export async function enterScore(page, label, value) {
  const inp = (await scoreRow(page, label)).locator('input[type=number]');
  await inp.click();
  await inp.fill(String(value));
  await inp.press('Tab');
}

/** Make a row the stamp target: the label itself opens the exercise editor, so click the row's padding. */
export async function pickRow(page, label) {
  await (await scoreRow(page, label)).click({ position: { x: 3, y: 3 } });
}

/** Wait until the grade page's autosave has written (it runs 3 s after the last edit). */
export async function settleSave(page) {
  await page.waitForTimeout(4500);
}

/** Paper grading: names, IDs and points pasted from a spreadsheet (Excel import of step B). */
export async function pastePoints(page, examId, tsvFile) {
  await page.goto(`${BASE}/exam/${examId}/manual`);
  await page.waitForTimeout(5000);
  await page.getByRole('button', { name: /Aus Excel importieren/ }).click();
  const modal = page.getByRole('dialog').last();
  await modal.locator('textarea').fill(fs.readFileSync(tsvFile, 'utf8'));
  await page.waitForTimeout(500);
  await modal.getByRole('button', { name: /Weiter: Vorschau/ }).click();
  await page.waitForTimeout(1500);
  const auto = modal.getByLabel(/Fehlende Schüler automatisch/);
  if ((await auto.count()) && !(await auto.isChecked())) await auto.check();
  await modal.getByRole('button', { name: /Weiter: Bestätigen/ }).click();
  await page.waitForTimeout(1000);
  await modal.getByRole('button', { name: /Import ausführen/ }).click();
  await page.waitForTimeout(5000);
}

/** Turn the grading view's sample-solution panel on or off (the choice persists in the profile). */
export async function solution(page, on) {
  const sw = page.getByRole('switch', { name: /Lösung/ }).or(page.getByLabel(/^Lösung$/)).first();
  await sw.waitFor({ timeout: 30000 });
  if ((await sw.isChecked()) !== on) {
    await sw.click();
    await page.waitForTimeout(on ? 20000 : 1500);
  }
}

// The connector talks to the backend itself: Vite's dev proxy ends long responses in a way Node's fetch trips over.
const API = process.env.DEMO_BACKEND ?? 'http://localhost:8000';

/** Minimal MCP client over the connector's stdio (newline-delimited JSON-RPC). */
export function connector(token, { studentData = true } = {}) {
  const proc = spawn(process.execPath, [path.join(ROOT, 'frontend/static/agent/examance-mcp.mjs'), ...(studentData ? ['--allow-student-data'] : [])], {
    env: { ...process.env, EXAMANCE_URL: BASE, EXAMANCE_API_URL: API, EXAMANCE_TOKEN: token },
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


/** The demo agent token (every permission), created once in Settings and kept in .state/agent-token. */
export async function createToken({ contentOnly = false } = {}) {
  const file = path.join(STATE, contentOnly ? 'agent-token-content' : 'agent-token');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const { ctx, page } = await open({ profile: 'berger' });
  await login(page, 'berger');
  await page.goto(BASE + '/settings');
  await page.waitForTimeout(3000);
  await page.getByRole('link', { name: /KI-Agenten/ }).first().click();
  await page.getByRole('button', { name: /Neuer Zugang/ }).first().click();
  const d = page.getByRole('dialog').last();
  await d.getByLabel(/^Name/).fill(contentOnly ? 'KI-Assistent für Aufgaben' : 'LM Studio auf dem Schul-Laptop');
  await d.locator('select').selectOption({ label: '30 Tage' });
  // Content only: the first eight permissions (exercises, exams, criterion sheets, shared material, server compile), no student data.
  if (contentOnly) for (const box of (await d.locator('input[type=checkbox]').all()).slice(0, 8)) await box.check(); // NOSONAR: UI steps run in order in one browser
  // Every permission; the local-AI confirmation appears once a student-data permission is ticked.
  const rounds = contentOnly ? 0 : 3;
  for (let round = 0; round < rounds; round++) {
    const boxes = d.locator('input[type=checkbox]:not(:checked):not(:disabled)');
    const n = await boxes.count(); // NOSONAR: UI steps run in order in one browser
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

