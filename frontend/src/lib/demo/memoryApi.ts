/** Stateful in-memory Examance API (`/api/v1`): the backend of the demo build (issue #608, docs/dev/demo.md) and the fake behind the vitest archive tests and the Playwright suite (frontend/CLAUDE.md, E2E). Framework-free (no vitest, Playwright or app imports); snake_case responses like the real API (`backend/app/schemas/*.py`), sealed blobs echoed. An unrouted request answers 404 and lands in `state.unhandled`, which fails the e2e test: extend this file, not the app. */

/* eslint-disable @typescript-eslint/no-explicit-any -- rows are loose JSON like the wire format; typing every table would copy the backend's schemas. */

export type FakeStorageMode = 'all-server' | 'hybrid';

export interface FakeApiOptions {
  /** The account's initial storage mode; `null` is an account that has not chosen one yet. Default `'all-server'`. */
  storageMode?: FakeStorageMode | null;
  /** Answers `/texlive/…` and `/latex-assets/…` (path parts after `/api/v1`), e.g. `texTreeRoute` of `tests/helpers/fakeTexTree.ts`; without it both are unrouted. */
  texTree?: (verb: string, parts: string[]) => FakeResponse | undefined;
}

export interface FakeResponse {
  status: number;
  body?: unknown;
  /** Extra response headers; errors carry the machine-readable `code` here, like the real backend. */
  headers?: Record<string, string>;
  /** Raw bytes for the binary endpoints (resource download); `body` is unused then. */
  bytes?: Uint8Array;
}

export interface Link {
  exercise_id: string;
  /** The exam version the link belongs to (issues #339, #348); missing means the first one, as the backend reads older clients. */
  version_id?: string;
  order_index?: number;
  mc_group_id?: string | null;
  sub_index?: number | null;
}

export interface FakeApiState {
  exams: Map<string, any>;
  exercises: Map<string, any>;
  /** Exam id to its exercise links (the `exam_exercises` junction rows). */
  links: Map<string, Link[]>;
  /** Exam id to its MC groups as sent by the client. */
  mcGroups: Map<string, any[]>;
  resources: any[];
  /** Exercise groups by id (variants and versions of one exercise share one). */
  groups: Map<string, any>;
  /** Exam id to its student identity blobs. */
  students: Map<string, any[]>;
  /** Exam id to its scan submissions. */
  submissions: Map<string, any[]>;
  /** Submission id to its per-exercise score rows. */
  scores: Map<string, any[]>;
  /** The key-envelope set last stored by `PUT /keys/envelopes`. */
  envelopes: { keyId: string | null; rows: any[] };
  /** The account's storage mode as the server records it. */
  storageMode: FakeStorageMode | null;
  gradingControlsSide: 'left' | 'right';
  gradingScratchOut: boolean;
  previewDrawnPages: boolean;
  /** Email of the last sign-in. */
  email: string;
  /** Role the sign-in reports; set `'admin'` before signing in to open the admin pages. */
  role: 'teacher' | 'admin';
  /** Accounts and always-allowed domains the admin page lists (`/admin/*`). */
  adminUsers: any[];
  adminDomains: any[];
  /** Exercises that exist but belong to another account and are private: `GET /exercises/:id` answers 404, like `get_readable_exercise`. */
  hiddenExerciseIds: Set<string>;
  /** Exam id to its pinned OMR templates (issue #239), newest first. */
  omrPins: Map<string, any[]>;
  /** Sealed exam statistics records by exam id (issue #238). */
  statistics: Map<string, any>;
  /** Every request seen, `"METHOD /path"`, in order. */
  requests: string[];
  /** Requests no route matched (see the file header). */
  unhandled: string[];
  /** The account's LaTeX package list (`/user/latex-packages`, issue #108). */
  latexPackages: any[];
  /** The account's edited layout templates (`/user/layout-templates`, issue #279). */
  layoutTemplates: any[];
  /** The account's room layouts for seating plans (`/rooms`). */
  rooms: any[];
  /** Server trash entries with results (`GET /trash/results/{id}` answers one without `scans`); the scans' raw bytes by submission id. */
  trashResults: (Record<string, any> & { id: string; scans?: Record<string, { bytes: Uint8Array; iv: string }> })[];
  /** Result shares a student can open (`POST /shares/:id/open`, issue #207): the expected `lookup_b64` and the content the server answers with. */
  resultShares: Map<string, { lookupB64: string; content: any }>;
  /** Stored grading review records (issue #226) by submission id: `{ id, submission_id, payload_ciphertext_b64, payload_iv_b64 }`. */
  gradingReviews: Map<string, any>;
  /** Courses, persistent students and enrolments by id (issue #374). */
  courses: Map<string, any>;
  rosterStudents: Map<string, any>;
  enrolments: Map<string, any>;
  /** Gradebook items and grades by id (issue #375). */
  gradeItems: Map<string, any>;
  gradeEntries: Map<string, any>;
  /** Participation notes by id (issue #389). */
  participationNotes: Map<string, any>;
  /** Own criterion sheets by id (issue #387); nobody else shares any. */
  criterionSheets: Map<string, any>;
  rosterReminderMonths: number | null;
}

export interface FakeApi {
  state: FakeApiState;
  handle(method: string, path: string, body?: unknown): FakeResponse;
  /** Back to the initial state, in place (the `state` object and its maps stay the same instances). */
  reset(): void;
}

/** The one teacher account every sign-in resolves to. It is bound into the key envelopes as AAD, so it must never change. */
export const FAKE_TEACHER_ID = 'e2e-teacher';
const DEFAULT_EMAIL = 'teacher@e2e.example';
/** Constant: the client pins a fingerprint of the stored envelopes, so their server fields must be stable. */
const FIXED_TIME = '2026-01-01T00:00:00.000Z';
const ALLOWED_MODES = new Set<FakeStorageMode>(['all-server', 'hybrid']);

type Handled = FakeResponse | undefined;

const ok = (body?: unknown): FakeResponse => ({ status: 200, body });
/** A short stand-in for what the bundled template loads (the backend parses the real .sty files). */
const TEMPLATE_PACKAGES = {
  packages: [
    { name: 'xcolor', options: '', source: 'packages', locked: null },
    { name: 'tikz', options: '', source: 'packages', locked: null },
    { name: 'geometry', options: 'left=1cm, right=1cm', source: 'packages', locked: 'layout' },
    { name: 'hyperref', options: 'hidelinks,final', source: 'packages', locked: 'omr' },
  ],
  tikz_libraries: [{ name: 'arrows.meta', source: 'packages' }],
};
const NO_LOGO = { source: 'none', mime_type: null, byte_size: 0, updated_at: null };
const created = (body?: unknown): FakeResponse => ({ status: 201, body });
const noContent = (): FakeResponse => ({ status: 204 });
const fail = (status: number, detail: string, code = 'ERR_UNKNOWN'): FakeResponse => ({
  status,
  body: { detail },
  headers: { code },
});
const notFound = (detail: string): FakeResponse => fail(404, detail, 'ERR_NOT_FOUND');
const conflict = (detail: string): FakeResponse => fail(409, detail, 'ERR_CONFLICT');

const uuid = (): string => crypto.randomUUID();

/** A valid PDF of *pages* blank A4 pages, for the fake compile jobs; each page has an (empty) content stream like a real compile, so it can be imposed. */
function blankPdf(pages: number): Uint8Array {
  const kids = Array.from({ length: pages }, (_, i) => `${i + 3} 0 R`).join(' ');
  const contents = pages + 3;
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', `<< /Type /Pages /Kids [${kids}] /Count ${pages} >>`];
  for (let i = 0; i < pages; i++) objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Contents ${contents} 0 R >>`);
  objs.push('<< /Length 0 >>\nstream\n\nendstream');
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  const entries = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${entries}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}
/** The word the click-to-source e2e test clicks (issue #347); a synced compile prints it and points SyncTeX at its line. */
export const SYNC_WORD = 'CLICKME';
/** Where the synced fake PDF prints `SYNC_WORD`, in PDF points from the page's top-left corner. */
export const SYNC_WORD_AT = { x: 100, y: 90 };

/** One A4 page with `SYNC_WORD` in Helvetica at `SYNC_WORD_AT`, so pdf.js finds the word under a click. */
function wordPdf(): Uint8Array {
  const stream = `BT /F1 12 Tf ${SYNC_WORD_AT.x} ${841.89 - SYNC_WORD_AT.y} Td (${SYNC_WORD}) Tj ET`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  const entries = offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${entries}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new TextEncoder().encode(out);
}

/** Uncompressed SyncTeX with one hbox on page 1 around `SYNC_WORD_AT`, recorded for the line of `latex` that holds `SYNC_WORD`; null without one. */
function wordSynctex(latex: string): string | null {
  const line = latex.split('\n').findIndex((l) => l.includes(SYNC_WORD)) + 1;
  if (line === 0) return null;
  const sp = (bp: number) => Math.round((bp * 65536 * 72.27) / 72);
  const { x, y } = SYNC_WORD_AT;
  return [
    'SyncTeX Version:1', 'Input:1:./main.tex', 'Output:xdv', 'Magnification:1000', 'Unit:1', 'X Offset:0', 'Y Offset:0', 'Content:',
    '{1', `[1,1:0,0:${sp(595)},${sp(842)},0`,
    `(1,${line}:${sp(x - 28)},${sp(y)}:${sp(300)},${sp(12)},${sp(3)}`, `x1,${line}:${sp(x - 28)},${sp(y)}`, ')',
    ']', '}1', '',
  ].join('\n');
}

/** The compile job's answer: a job that asked for SyncTeX and holds `SYNC_WORD` gets the word PDF with its SyncTeX, every other one the blank three-page PDF. */
function compileAnswer(job: { latex: string; synctex: boolean } | undefined): FakeResponse {
  const sync = job?.synctex ? wordSynctex(job.latex) : null;
  if (!sync) return { status: 200, bytes: blankPdf(3), headers: { 'content-type': 'application/pdf' } };
  const b64 = (bytes: Uint8Array) => btoa(String.fromCodePoint(...bytes));
  return ok({ pdf_b64: b64(wordPdf()), aux: {}, synctex_b64: b64(new TextEncoder().encode(sync)), synctex_line_shift: 0 });
}

const now = (): string => new Date().toISOString();

/** `create_versions` / `replace_versions`: a body without versions is one version A holding the legacy `page_breaks`. */
function versionsFrom(body: any, fallbackBreaks: unknown): any[] {
  const list = Array.isArray(body.versions) && body.versions.length > 0
    ? body.versions
    : [{ id: uuid(), kind: 'group', label: 'A', order_index: 0, datum: null, page_breaks: fallbackBreaks ?? null }];
  return list.map((v: any, idx: number) => ({
    id: v.id ?? uuid(),
    kind: v.kind ?? 'group',
    label: v.label,
    order_index: v.order_index ?? idx,
    datum: v.datum ?? null,
    page_breaks: v.page_breaks ?? null,
  }));
}

/** `apply_page_code_rule`: two or more versions need page codes. */
function applyPageCodeRule(exam: any): void {
  if ((exam.versions ?? []).length >= 2) exam.page_codes = true;
}

/** `\begin{Aufgabe}[N]` override, else `\BE`/`\Lmulti` 1, `\hBE` 0.5, `\qBE` 0.25 (`parse_exercise_score` in the backend). */
export function parseExerciseScore(latex: string | null | undefined): number {
  if (!latex) return 0;
  const override = /\\begin\{Aufgabe\}\[([\d.]+)\]/.exec(latex);
  if (override) {
    const parsed = Number.parseFloat(override[1]);
    if (!Number.isNaN(parsed)) return parsed;
  }
  const count = (re: RegExp) => [...latex.matchAll(re)].length;
  return count(/\\BE\b/g) + count(/\\Lmulti\b/g) + count(/\\hBE\b/g) * 0.5 + count(/\\qBE\b/g) * 0.25;
}

/** Decoded byte length of a base64 string. */
function base64Length(b64: string): number {
  let padding = 0;
  if (b64.endsWith('==')) padding = 2;
  else if (b64.endsWith('=')) padding = 1;
  return Math.floor((b64.length * 3) / 4) - padding;
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.codePointAt(i) ?? 0;
  return bytes;
}

/** `base` overlaid with `over`, skipping undefined values (JSON would drop them; direct callers would not). */
/** The sealed scan as raw bytes, its IV in a header (issue #414). */
function scanBytesRoute(sub: any): Handled {
  if (!sub.scan_ciphertext_b64) return notFound('This submission has no scan.');
  return { status: 200, bytes: base64ToBytes(sub.scan_ciphertext_b64), headers: { 'X-Scan-Iv': sub.scan_iv_b64, 'content-type': 'application/vnd.examance.sealed' } };
}

function withDefaults<T extends object>(base: T, over: Record<string, any>): T {
  const out: Record<string, any> = { ...base };
  for (const [key, value] of Object.entries(over)) if (value !== undefined) out[key] = value;
  return out as T;
}

/** Accounts the admin page lists: one pending registration, one active teacher, one open invitation (long addresses on purpose). */
function seedAdminUsers(): any[] {
  const all = { server_results: true, server_latex: true, exercise_sharing: true, result_delivery: true };
  return [
    { id: 'u-pending', email: 'very.long.firstname.lastname@grundschule-am-beispielweg.example', role: 'teacher', created_at: '2026-10-01T08:00:00Z', approved_at: null, registration_note: 'Mathematik und Physik, Klasse 9b — bitte freischalten.', features: all, password_set: true },
    { id: 'u-active', email: 'teacher@e2e.example', role: 'teacher', created_at: '2026-09-01T08:00:00Z', approved_at: '2026-09-01T08:00:00Z', registration_note: null, features: all, password_set: true },
    { id: 'u-invited', email: 'neue.kollegin.mit.langem.namen@gymnasium-beispielstadt.example', role: 'admin', created_at: '2026-09-20T08:00:00Z', approved_at: '2026-09-20T08:00:00Z', registration_note: null, features: { server_results: false, server_latex: true, exercise_sharing: false, result_delivery: false }, password_set: false },
  ];
}

function seedAdminDomains(): any[] {
  return [
    { id: 'd-1', domain: 'gymnasium-beispielstadt.example', features: { server_results: true, server_latex: false, exercise_sharing: true, result_delivery: false }, created_at: '2026-09-01T08:00:00Z' },
  ];
}

/** Security settings page: a fully enrolled account with no passkeys. */
function mfa(method: string, parts: string[]): Handled {
  if (method === 'GET' && parts[1] === 'status') {
    return ok({
      enrolled: ['password', 'totp'],
      key_capable: ['password'],
      required_factor_count: 2,
      complete: true,
      remaining_backup_codes: 8,
      has_recovery_code: true,
      recovery_created_at: FIXED_TIME,
      password_changed_at: null,
      password_last_used_at: null,
      totp_created_at: FIXED_TIME,
      totp_last_used_at: null,
    });
  }
  return undefined;
}

function webauthn(method: string, parts: string[]): Handled {
  if (method === 'GET' && parts[1] === 'credentials') return ok({ credentials: [] });
  // /unlock asks for these on load (passkey autofill); a challenge nobody answers.
  if (method === 'POST' && parts[1] === 'login' && parts[2] === 'options') {
    const challenge = 'AAAAAAAAAAAAAAAAAAAAAA';
    return ok({
      handle: 'fake-handle',
      challenge_b64: challenge,
      options_json: JSON.stringify({ challenge, rpId: 'localhost', allowCredentials: [], userVerification: 'required', timeout: 300000 }),
    });
  }
  return undefined;
}

function training(method: string, parts: string[]): Handled {
  if (method === 'GET' && parts[1] === 'status') return ok({ enabled: false, retention_days: null });
  return undefined;
}

/** Public retention periods for the privacy statement; the backend's defaults. */
function privacy(method: string, parts: string[]): Handled {
  if (method === 'GET' && parts[1] === 'retention') {
    return ok({
      grace_days: 7,
      audit_log_days: 365,
      registration_link_hours: 24,
      pending_account_days: 90,
      contribution_days: 30,
      contribution_pending_days: 180,
      training_sample_days: 730,
      layout_report_days: 90,
      result_share_max_days: 90,
      delivery_status_days: 30,
    });
  }
  return undefined;
}

function logoRoute(method: string, parts: string[], body: any): Handled {
  // No default logo file in the fake: the account prints none until it uploads one (issue #46).
  if (method === 'GET' && parts.length === 2) return ok({ ...NO_LOGO, mode: 'default' });
  if (method === 'GET' && parts[2] === 'file') return notFound('No logo.');
  if (method === 'PUT') {
    const custom = body?.mode === 'custom';
    return ok({ ...NO_LOGO, mode: body?.mode ?? 'default', ...(custom ? { source: 'account', mime_type: 'image/png', byte_size: 1 } : {}) });
  }
  if (method === 'DELETE') return ok({ ...NO_LOGO, mode: 'default' });
  return undefined;
}

/** Exercise sharing (issue #65): nobody shares anything in the fake. */
function sharingStubs(method: string, id: string, sub: string | undefined, rest: string[]): Handled {
  if (method === 'GET' && !sub && (id === 'shared' || id === 'sync-status')) return ok([]);
  if (method === 'GET' && id === 'contributions' && sub === 'summary' && rest.length === 0) {
    return ok({ incoming_pending: 0, pending_by_group: [] });
  }
  return undefined;
}

function mergeSubmission(existing: any, body: any): void {
  existing.pseudonym_hmac = body.pseudonym_hmac;
  if (body.total_score != null) existing.total_score = body.total_score;
  if (body.scan_ciphertext_b64) {
    existing.scan_ciphertext_b64 = body.scan_ciphertext_b64;
    existing.scan_iv_b64 = body.scan_iv_b64 ?? null;
  }
  // An absent annotation layer means "leave it"; deleting is explicit.
  if (body.annotation_ciphertext_b64) {
    existing.annotation_ciphertext_b64 = body.annotation_ciphertext_b64;
    existing.annotation_iv_b64 = body.annotation_iv_b64 ?? null;
  } else if (body.clear_annotations) {
    existing.annotation_ciphertext_b64 = null;
    existing.annotation_iv_b64 = null;
  }
}

function examLogo(method: string, rest: string[], body: any): Handled {
  if (rest.length === 0) {
    // The account has no logo, so an exam that follows it prints none (issue #46).
    if (method === 'GET') return ok({ ...NO_LOGO, mode: 'account' });
    if (method === 'PUT') {
      const custom = body?.mode === 'custom';
      return ok({ ...NO_LOGO, mode: body?.mode ?? 'account', ...(custom ? { source: 'exam', mime_type: 'image/png', byte_size: 1 } : {}) });
    }
  }
  if (rest[0] === 'file' && method === 'GET') return notFound('No logo.');
  return undefined;
}

function shareStubs(method: string, rest: string[]): Handled {
  if (method === 'GET' && rest.length === 0) return ok([]);
  if (method === 'DELETE') return noContent();
  return undefined;
}

function deliveryStubs(method: string, rest: string[]): Handled {
  if (method === 'GET' && rest.length === 0) return ok([]);
  if (method === 'POST' && rest[0] === 'check') return ok([]);
  if (method === 'POST' && rest[0] === 'close') return noContent();
  return undefined;
}

/** Result shares (issue #207), delivery statuses (issue #221) and objections (issue #226): nothing exists in the fake, so lists are empty and revoking or closing is a no-op. */
function shareAndDeliveryStubs(method: string, sub: string, rest: string[]): Handled {
  if (sub === 'shares') return shareStubs(method, rest);
  if (sub === 'deliveries') return deliveryStubs(method, rest);
  // Objections (issue #226) and their kept records: nobody objects in the fake.
  if (sub === 'reviews' && method === 'GET' && rest.length === 0) return ok([]);
  return undefined;
}

function userMatchesStatus(u: any, status: string): boolean {
  if (status === 'pending') return u.approved_at === null;
  if (status === 'active') return u.approved_at !== null;
  return true;
}

/** A course PATCH (issue #374): absent fields stay, `details: null` clears the sealed details. */
function patchCourse(row: any, payload: any): FakeResponse {
  if (payload.title !== undefined) row.title = payload.title;
  if (payload.archived !== undefined) row.archived_at = payload.archived ? (row.archived_at ?? new Date().toISOString()) : null;
  if ('details' in payload) row.details = payload.details;
  return ok(row);
}

export function createFakeApi(opts: FakeApiOptions = {}): FakeApi {
  const initialMode = (): FakeStorageMode | null => (opts.storageMode === undefined ? 'all-server' : opts.storageMode);

  /** Compile jobs by id: what each asked for (issue #347). */
  const compileJobs = new Map<string, { latex: string; synctex: boolean }>();
  const state: FakeApiState = {
    exams: new Map(),
    exercises: new Map(),
    links: new Map(),
    mcGroups: new Map(),
    resources: [],
    groups: new Map(),
    students: new Map(),
    submissions: new Map(),
    scores: new Map(),
    omrPins: new Map(),
    statistics: new Map(),
    envelopes: { keyId: null, rows: [] },
    storageMode: initialMode(),
    gradingControlsSide: 'left',
    gradingScratchOut: true,
    previewDrawnPages: true,
    email: DEFAULT_EMAIL,
    role: 'teacher',
    adminUsers: seedAdminUsers(),
    adminDomains: seedAdminDomains(),
    hiddenExerciseIds: new Set(),
    requests: [],
    unhandled: [],
    latexPackages: [],
    layoutTemplates: [],
    rooms: [],
    trashResults: [],
    resultShares: new Map(),
    gradingReviews: new Map(),
    courses: new Map(),
    rosterStudents: new Map(),
    enrolments: new Map(),
    gradeItems: new Map(),
    gradeEntries: new Map(),
    participationNotes: new Map(),
    criterionSheets: new Map(),
    rosterReminderMonths: null,
  };

  function reset(): void {
    compileJobs.clear();
    state.exams.clear();
    state.exercises.clear();
    state.links.clear();
    state.mcGroups.clear();
    state.resources = [];
    state.groups.clear();
    state.students.clear();
    state.submissions.clear();
    state.scores.clear();
    state.omrPins.clear();
    state.trashResults = [];
    state.statistics.clear();
    state.envelopes = { keyId: null, rows: [] };
    state.storageMode = initialMode();
    state.gradingControlsSide = 'left';
    state.gradingScratchOut = true;
    state.previewDrawnPages = true;
    state.email = DEFAULT_EMAIL;
    state.role = 'teacher';
    state.adminUsers = seedAdminUsers();
    state.adminDomains = seedAdminDomains();
    state.hiddenExerciseIds.clear();
    state.requests.length = 0;
    state.unhandled.length = 0;
    state.latexPackages = [];
    state.layoutTemplates = [];
    state.rooms = [];
    state.resultShares.clear();
    state.gradingReviews.clear();
    state.courses.clear();
    state.rosterStudents.clear();
    state.enrolments.clear();
    state.gradeItems.clear();
    state.gradeEntries.clear();
    state.participationNotes.clear();
    state.criterionSheets.clear();
    state.rosterReminderMonths = null;
  }

  /* ------------------------------------------------------------------------ */
  /* Auth, keys, user                                                          */
  /* ------------------------------------------------------------------------ */

  const authStep = () => ({
    id: FAKE_TEACHER_ID,
    email: state.email,
    role: state.role,
    status: 'ok',
    satisfied: ['password', 'totp'],
    available: ['password', 'totp'],
  });

  function auth(method: string, parts: string[], body: any): Handled {
    const [, action, step] = parts;
    // Self-registration: every completion waits for an admin.
    if (action === 'register') {
      if (method === 'POST' && step === 'complete') return ok({ status: 'pending' });
      if (method === 'POST') return ok({ message: 'If this address can be registered, a link was sent.' });
    }
    if (method !== 'POST') return undefined;
    // Self-deletion link: any token previews the signed-in address and deletes on confirm.
    if (action === 'account-deletion') {
      if (step === 'preview') return ok({ email: state.email, keep_exercises: false, expires_at: '2099-01-01T00:00:00Z' });
      if (step === 'confirm') return ok({ status: 'ok', account_deleted: true, kept_exercises: false });
    }
    if (action === 'login') {
      // Any credentials are accepted: the suite tests the app, not the login policy.
      state.email = String(body?.email ?? DEFAULT_EMAIL).trim().toLowerCase();
      return ok(authStep());
    }
    if (action === 'refresh') return ok(authStep());
    if (action === 'logout') return noContent();
    return undefined;
  }

  const envelopeList = () => ({
    key_id_b64: state.envelopes.keyId,
    envelopes: state.envelopes.rows,
    // Nothing here is lost: a first sign-in may always create the key, seeded exams or not.
    fresh_account: state.envelopes.rows.length === 0,
  });

  function keys(method: string, parts: string[], body: any): Handled {
    const [, resource, id] = parts;
    if (resource !== 'envelopes') return undefined;
    if (!id && method === 'GET') return ok(envelopeList());
    if (!id && method === 'PUT') {
      const previous = state.envelopes.rows;
      state.envelopes = {
        keyId: body.key_id_b64,
        // A wrap that is stored again keeps its server-assigned id and timestamp.
        rows: (body.envelopes ?? []).map((env: any) => {
          const before = previous.find(
            (row) => row.kind === env.kind && (row.credential_id_b64 ?? null) === (env.credential_id_b64 ?? null),
          );
          return {
            ...env,
            credential_id_b64: env.credential_id_b64 ?? null,
            id: before?.id ?? uuid(),
            key_id_b64: body.key_id_b64,
            envelope_version: body.envelope_version ?? 1,
            invalidated_at: null,
            created_at: before?.created_at ?? FIXED_TIME,
          };
        }),
      };
      return ok(envelopeList());
    }
    if (id && method === 'DELETE') {
      if (!state.envelopes.rows.some((row) => row.id === id)) return notFound('Envelope not found.');
      state.envelopes.rows = state.envelopes.rows.filter((row) => row.id !== id);
      return noContent();
    }
    return undefined;
  }

  // Like the backend, an admin account gets no storage mode and no features (issue #58).
  const capabilities = () => ({
    account_id: FAKE_TEACHER_ID,
    storage_mode: state.storageMode,
    grading_controls_side: state.gradingControlsSide,
    grading_scratch_out: state.gradingScratchOut,
    preview_drawn_pages: state.previewDrawnPages,
    roster_reminder_months: state.rosterReminderMonths,
    allowed_storage_modes: state.role === 'admin' ? [] : [...ALLOWED_MODES],
    features:
      state.role === 'admin'
        ? { server_results: false, server_latex: false, result_delivery: false, result_mail: false, result_bounces: false, training_donation: false }
        : { server_results: true, server_latex: true, result_delivery: true, result_mail: true, result_bounces: false, training_donation: true },
  });

  function latexPackagesRoute(method: string, body: any): Handled {
    // Stored as sent: the frontend validates entries itself, the backend tests cover the 422s.
    if (method === 'GET') return ok({ entries: state.latexPackages });
    if (method === 'PUT') {
      state.latexPackages = Array.isArray(body?.entries) ? body.entries : [];
      return ok({ entries: state.latexPackages });
    }
    return undefined;
  }

  function layoutTemplatesRoute(method: string, body: any): Handled {
    if (method === 'GET') return ok({ templates: state.layoutTemplates });
    if (method === 'PUT') {
      state.layoutTemplates = Array.isArray(body?.templates) ? body.templates : [];
      return ok({ templates: state.layoutTemplates });
    }
    return undefined;
  }

  function setStorageMode(body: any): FakeResponse {
    if (!ALLOWED_MODES.has(body?.mode)) {
      return fail(403, 'This storage mode is not enabled for your account.', 'ERR_STORAGE_MODE_NOT_ALLOWED');
    }
    if (state.storageMode !== (body.expected ?? null)) {
      return fail(409, 'The storage mode was changed elsewhere.', 'ERR_STORAGE_MODE_CHANGED');
    }
    state.storageMode = body.mode;
    return ok(capabilities());
  }

  function trashResultsRoute([entryId, , submissionId]: string[]): Handled {
    if (!entryId) return ok(state.trashResults.map((e) => e.id));
    const entry = state.trashResults.find((e) => e.id === entryId);
    if (!entry) return { status: 404, body: { detail: 'Trash entry not found.' }, headers: { code: 'ERR_TRASH_NOT_FOUND' } };
    const { scans, ...results } = entry;
    if (!submissionId) return ok(results);
    const scan = scans?.[submissionId];
    return scan ? { status: 200, bytes: scan.bytes, headers: { 'X-Scan-Iv': scan.iv } } : { status: 404, body: { detail: 'No scan.' } };
  }

  function purgeServerStudentData(body: any): FakeResponse {
    state.trashResults = state.trashResults.filter((e) => !(body?.trash_entries ?? []).includes(e.id));
    let students = 0;
    let submissions = 0;
    for (const examId of state.exams.keys()) {
      students += state.students.get(examId)?.length ?? 0;
      submissions += state.submissions.get(examId)?.length ?? 0;
      for (const sub of state.submissions.get(examId) ?? []) state.scores.delete(sub.id);
      state.students.delete(examId);
      state.submissions.delete(examId);
    }
    return ok({ status: 'ok', purged_student_identities: students, purged_submissions: submissions });
  }

  function roomsRoute(method: string, roomId: string | undefined, body: any): Handled {
    if (method === 'GET' && !roomId) return ok({ rooms: state.rooms });
    if (method === 'PUT' && roomId) {
      state.rooms = state.rooms.some((r) => r.id === roomId) ? state.rooms.map((r) => (r.id === roomId ? body : r)) : [...state.rooms, body];
      return ok(body);
    }
    if (method === 'DELETE' && roomId) {
      state.rooms = state.rooms.filter((r) => r.id !== roomId);
      return noContent();
    }
    return undefined;
  }

  function user(method: string, parts: string[], body: any): Handled {
    const [, action] = parts;
    if (method === 'GET' && action === 'capabilities') return ok(capabilities());
    if (method === 'POST' && action === 'me' && parts[2] === 'deletion-request') {
      return ok({ status: 'sent', expires_in_minutes: 60 });
    }
    if (method === 'GET' && action === 'agent-tokens' && parts.length === 2) {
      return ok({ tokens: [], server_version: '0.0.0', min_bridge_version: '0.0.0', scopes: [] });
    }
    if (action === 'latex-packages') return latexPackagesRoute(method, body);
    if (action === 'layout-templates') return layoutTemplatesRoute(method, body);
    if (action === 'logo') return logoRoute(method, parts, body);
    if (method === 'PUT') return action === 'storage-mode' ? setStorageMode(body) : accountSettingRoute(action, body);
    if (method === 'POST' && action === 'purge-server-student-data') return purgeServerStudentData(body);
    return undefined;
  }

  /** The account's grading preferences (`PUT /user/<setting>`). */
  function accountSettingRoute(action: string, body: any): Handled {
    if (action === 'grading-controls-side') {
      state.gradingControlsSide = body?.grading_controls_side === 'right' ? 'right' : 'left';
      return ok(capabilities());
    }
    if (action === 'grading-scratch-out') {
      state.gradingScratchOut = body?.grading_scratch_out !== false;
      return ok(capabilities());
    }
    if (action === 'roster-reminder') {
      state.rosterReminderMonths = typeof body?.roster_reminder_months === 'number' ? body.roster_reminder_months : null;
      return ok(capabilities());
    }
    if (action === 'preview-drawn-pages') {
      state.previewDrawnPages = body?.preview_drawn_pages !== false;
      return ok(capabilities());
    }
    return undefined;
  }

  /* ------------------------------------------------------------------------ */
  /* Exercises                                                                 */
  /* ------------------------------------------------------------------------ */

  const exerciseResponse = (ex: any): Record<string, any> =>
    withDefaults<Record<string, any>>(
      {
        teacher_id: FAKE_TEACHER_ID,
        name: null as string | null,
        topic_tag: null,
        grade: null,
        subject: null,
        latex_body: '' as string | null,
        code_withheld: false,
        max_points: 0,
        version: 1,
        exercise_group_id: null,
        variant_key: null,
        is_current: true,
        order_index: 1,
        question_type: 'free_text',
        correct_answers: null,
        penalty: 0,
        mc_group_id: null,
        sub_index: null,
      },
      ex,
    );

  /** The group of an exercise being created. A known id adopts the group's metadata. An unknown id is created on the spot: the real backend answers 404, but the archive tests hand in ids of groups that only exist in their IndexedDB fixtures. */
  function resolveGroup(groupId: string | null | undefined, meta: any): any {
    const existing = groupId ? state.groups.get(groupId) : undefined;
    if (existing) return existing;
    const group = {
      id: groupId || uuid(),
      teacher_id: FAKE_TEACHER_ID,
      name: meta.name || 'Untitled Group',
      topic_tag: meta.topic_tag ?? null,
      grade: meta.grade ?? null,
      subject: meta.subject ?? null,
      created_at: now(),
    };
    state.groups.set(group.id, group);
    return group;
  }

  /** Adds an exercise row under a group, with the group's metadata, like `create_exercise` and its siblings. */
  function addExercise(group: any, fields: Record<string, any>): any {
    const id = fields.id ?? uuid();
    const exercise = {
      version: 1,
      is_current: true,
      question_type: 'free_text',
      correct_answers: null,
      penalty: 0,
      order_index: 1,
      ...fields,
      id,
      teacher_id: FAKE_TEACHER_ID,
      name: group.name,
      topic_tag: group.topic_tag,
      grade: group.grade,
      subject: group.subject,
      exercise_group_id: group.id,
    };
    state.exercises.set(id, exercise);
    return exercise;
  }

  function createExercise(body: any): FakeResponse {
    if (body.id && state.exercises.has(body.id)) return conflict('An exercise with this id already exists.');
    const group = resolveGroup(body.exercise_group_id, body);
    const withheld = body.code_withheld ?? false;
    const exercise = addExercise(group, {
      ...body,
      latex_body: withheld ? null : (body.latex_body ?? ''),
      code_withheld: withheld,
      max_points: body.latex_body ? parseExerciseScore(body.latex_body) : (body.max_points ?? 0),
    });
    return created(exerciseResponse(exercise));
  }

  const EXERCISE_FIELDS = [
    'name',
    'topic_tag',
    'grade',
    'subject',
    'latex_body',
    'variant_key',
    'question_type',
    'correct_answers',
    'penalty',
  ] as const;

  function updateExercise(id: string, body: any): FakeResponse {
    const exercise = state.exercises.get(id);
    if (!exercise) return notFound('Exercise not found');
    for (const field of EXERCISE_FIELDS) if (body[field] != null) exercise[field] = body[field];
    // Points follow the LaTeX only when there is some (an empty body must not zero the score scale).
    if (body.latex_body) exercise.max_points = parseExerciseScore(body.latex_body);
    else if (body.max_points != null) exercise.max_points = body.max_points;
    if (body.exercise_group_id != null) exercise.exercise_group_id = body.exercise_group_id;

    cascadeGroupMeta(exercise, body);
    return ok(exerciseResponse(exercise));
  }

  /** Group metadata is shared by every variant and version: changing it cascades. */
  function cascadeGroupMeta(exercise: any, body: any): void {
    const meta = ['name', 'topic_tag', 'grade', 'subject'].filter((field) => body[field] != null);
    if (!exercise.exercise_group_id || meta.length === 0) return;
    const group = state.groups.get(exercise.exercise_group_id);
    for (const field of meta) if (group) group[field] = body[field];
    for (const sister of state.exercises.values()) {
      if (sister.exercise_group_id === exercise.exercise_group_id) {
        for (const field of meta) sister[field] = body[field];
      }
    }
  }

  function copyResources(sourceId: string, targetId: string): void {
    const copies = state.resources
      .filter((row) => row.exercise_id === sourceId)
      .map((row) => ({ ...row, id: uuid(), exercise_id: targetId }));
    state.resources.push(...copies);
  }

  /** The group of an exercise that is about to get a version or a variant (made on demand for old rows). */
  function groupOf(exercise: any): any {
    const group = resolveGroup(exercise.exercise_group_id, exercise);
    exercise.exercise_group_id = group.id;
    return group;
  }

  function newVersion(id: string, body: any): FakeResponse {
    const old = state.exercises.get(id);
    if (!old) return notFound('Exercise not found');
    old.is_current = false;
    const group = groupOf(old);
    const latex = body.latex_body ?? old.latex_body;
    const next = addExercise(group, {
      latex_body: latex,
      max_points: latex ? parseExerciseScore(latex) : old.max_points,
      version: old.version + 1,
      variant_key: body.variant_key || old.variant_key,
      question_type: old.question_type,
      correct_answers: old.correct_answers,
      penalty: old.penalty,
    });
    // `name`, `topic_tag`, ... of the body override the group's for this version only.
    for (const field of ['name', 'topic_tag', 'grade', 'subject'] as const) if (body[field] != null) next[field] = body[field];
    copyResources(old.id, next.id);
    return created(exerciseResponse(next));
  }

  function newVariant(id: string, body: any): FakeResponse {
    const base = state.exercises.get(id);
    if (!base) return notFound('Exercise not found');
    const group = groupOf(base);
    const variant = addExercise(group, {
      latex_body: body.latex_body ?? null,
      max_points: body.latex_body ? parseExerciseScore(body.latex_body) : (body.max_points ?? 0),
      variant_key: body.variant_key ?? null,
      question_type: base.question_type,
      correct_answers: base.correct_answers,
      penalty: base.penalty,
    });
    copyResources(base.id, variant.id);
    return created(exerciseResponse(variant));
  }

  /** `duplicate_own_group`: the current row of every variant into a new group, no provenance (issue #121). */
  function duplicateExercise(id: string): FakeResponse {
    const source = state.exercises.get(id);
    if (!source) return notFound('Exercise not found');
    const origin = source.exercise_group_id ? state.groups.get(source.exercise_group_id) : undefined;
    const sources = source.exercise_group_id
      ? [...state.exercises.values()].filter((e) => e.exercise_group_id === source.exercise_group_id && e.is_current)
      : [source];
    const base = origin ?? source;
    const group = resolveGroup(undefined, { ...base, name: `${base.name || 'Untitled Group'} (Kopie)` });
    const rows = sources.map((src) => {
      const row = addExercise(group, {
        latex_body: src.latex_body,
        max_points: src.max_points,
        variant_key: src.variant_key,
        question_type: src.question_type,
        correct_answers: structuredClone(src.correct_answers),
        penalty: src.penalty,
        code_withheld: src.code_withheld ?? false,
      });
      copyResources(src.id, row.id);
      return row;
    });
    return created({ group_id: group.id, exercises: rows.map(exerciseResponse) });
  }

  function updateGroup(id: string, body: any): FakeResponse {
    const group = state.groups.get(id);
    if (!group) return notFound('Exercise group not found');
    const meta = ['name', 'topic_tag', 'grade', 'subject'].filter((field) => body[field] != null);
    for (const field of meta) group[field] = body[field];
    // Library flags (issue #252) live on the group; the listing copies them onto its rows.
    if (body.is_favorite != null) group.is_favorite = body.is_favorite;
    if (body.archived != null) group.archived_at = body.archived ? (group.archived_at ?? now()) : null;
    for (const exercise of state.exercises.values()) {
      if (exercise.exercise_group_id === id) for (const field of meta) exercise[field] = body[field];
    }
    return ok(group);
  }

  function usage(id: string): FakeResponse {
    if (!state.exercises.has(id)) return notFound('Exercise not found');
    const exams = [...state.exams.values()].filter((exam) =>
      (state.links.get(exam.id) ?? []).some((link) => link.exercise_id === id),
    );
    return ok({
      exam_count: exams.length,
      exams: exams.map((exam) => ({ id: exam.id, title: exam.title, datum: exam.datum ?? null })),
    });
  }

  function deleteExercise(id: string): FakeResponse {
    // Idempotent, like the real endpoint: an unknown id is already the requested state.
    state.exercises.delete(id);
    for (const [examId, links] of state.links) {
      state.links.set(examId, links.filter((link) => link.exercise_id !== id));
    }
    state.resources = state.resources.filter((row) => row.exercise_id !== id);
    return noContent();
  }

  function listExercises(query: URLSearchParams): FakeResponse {
    const groupId = query.get('group_id');
    const currentOnly = query.get('current_only') !== 'false';
    const search = query.get('search')?.toLowerCase();
    const rows = [...state.exercises.values()].filter((ex) => {
      if (currentOnly && ex.is_current === false) return false;
      if (groupId && ex.exercise_group_id !== groupId) return false;
      for (const field of ['topic_tag', 'grade', 'subject']) {
        const wanted = query.get(field);
        if (wanted && ex[field] !== wanted) return false;
      }
      if (search) {
        const haystack = [ex.name, ex.latex_body, ex.topic_tag, ex.grade, ex.subject, ex.variant_key];
        if (!haystack.some((value) => String(value ?? '').toLowerCase().includes(search))) return false;
      }
      return true;
    });
    return ok(rows.map((ex) => ({ ...exerciseResponse(ex), ...groupFlagsOf(ex.exercise_group_id) })));
  }

  function groupFlagsOf(groupId: string | null | undefined): Record<string, unknown> {
    const group = groupId ? state.groups.get(groupId) : undefined;
    return {
      group_favorite: group?.is_favorite === true,
      group_archived_at: group?.archived_at ?? null,
      group_share_asked: false,
    };
  }

  const resourceMeta = (row: any) => {
    const { content_b64: _content, ...meta } = row;
    return meta;
  };

  function resourceRoutes(method: string, exerciseId: string, rest: string[], body: any): Handled {
    const [resourceId] = rest;
    const rows = state.resources.filter((row) => row.exercise_id === exerciseId);
    if (!resourceId) {
      if (method === 'GET') {
        return ok([...rows].sort((a, b) => a.filename.localeCompare(b.filename)).map(resourceMeta));
      }
      if (method === 'POST') {
        const existing = rows.find((row) => row.filename === body.filename);
        const content = body.content_b64 ?? '';
        if (existing) {
          Object.assign(existing, {
            mime_type: body.mime_type ?? 'application/octet-stream',
            byte_size: base64Length(content),
            content_b64: content,
          });
          return created(resourceMeta(existing));
        }
        const row = {
          id: uuid(),
          exercise_id: exerciseId,
          filename: body.filename,
          mime_type: body.mime_type ?? 'application/octet-stream',
          byte_size: base64Length(content),
          content_b64: content,
          created_at: now(),
        };
        state.resources.push(row);
        return created(resourceMeta(row));
      }
      return undefined;
    }
    const row = rows.find((candidate) => candidate.id === resourceId);
    if (method === 'DELETE') {
      state.resources = state.resources.filter((candidate) => candidate !== row);
      return noContent();
    }
    if (!row) return notFound('Resource not found');
    if (method === 'GET') {
      return {
        status: 200,
        bytes: base64ToBytes(row.content_b64),
        headers: { 'content-type': row.mime_type },
      };
    }
    if (method === 'PATCH') {
      if (rows.some((other) => other !== row && other.filename === body.filename)) {
        return conflict('A resource with this name already exists for this exercise.');
      }
      row.filename = body.filename;
      return ok(resourceMeta(row));
    }
    return undefined;
  }

  function exerciseById(method: string, id: string, body: any): Handled {
    if (method === 'GET') {
      const exercise = state.hiddenExerciseIds.has(id) ? undefined : state.exercises.get(id);
      return exercise ? ok(exerciseResponse(exercise)) : notFound('Exercise not found');
    }
    if (method === 'PATCH') return updateExercise(id, body);
    if (method === 'DELETE') return deleteExercise(id);
    return undefined;
  }

  function exerciseSubRoute(method: string, id: string, sub: string, rest: string[], body: any): Handled {
    if (sub === 'new-version' && method === 'POST') return newVersion(id, body);
    if (sub === 'new-variant' && method === 'POST') return newVariant(id, body);
    if (sub === 'duplicate' && method === 'POST') return duplicateExercise(id);
    if (sub === 'usage' && method === 'GET') return usage(id);
    if (sub === 'resources') {
      if (!state.exercises.has(id)) return method === 'DELETE' ? noContent() : notFound('Exercise not found');
      return resourceRoutes(method, id, rest, body);
    }
    return undefined;
  }

  function exercises(method: string, parts: string[], query: URLSearchParams, body: any): Handled {
    const [, id, sub, ...rest] = parts;
    if (!id) {
      if (method === 'GET') return listExercises(query);
      if (method === 'POST') return createExercise(body);
      return undefined;
    }
    const stub = sharingStubs(method, id, sub, rest);
    if (stub) return stub;
    if (id === 'groups') {
      return method === 'PATCH' && sub && rest.length === 0 ? updateGroup(sub, body) : undefined;
    }
    return sub ? exerciseSubRoute(method, id, sub, rest, body) : exerciseById(method, id, body);
  }

  /* ------------------------------------------------------------------------ */
  /* Exams                                                                     */
  /* ------------------------------------------------------------------------ */

  /** Mirrors the backend's exam topic rule: trimmed, blank means none. */
  const normalizeTopic = (value: unknown) => (typeof value === 'string' ? value.trim() || null : null);

  /** The exam's versions in print order (`exam_versions`); every exam has at least one. */
  const versionsOfExam = (exam: any): any[] => [...(exam.versions ?? [])].sort((a, b) => a.order_index - b.order_index);
  const defaultVersionId = (exam: any): string => versionsOfExam(exam)[0]?.id;

  function examResponse(exam: any) {
    const fallbackVersion = defaultVersionId(exam);
    const links = (state.links.get(exam.id) ?? [])
      .map((link, idx) => ({ link, idx }))
      .filter(({ link }) => state.exercises.has(link.exercise_id))
      .sort(
        (a, b) =>
          (a.link.order_index ?? a.idx + 1) - (b.link.order_index ?? b.idx + 1) ||
          (a.link.sub_index ?? 0) - (b.link.sub_index ?? 0),
      );
    const exercises: Record<string, any>[] = links.map(({ link, idx }) => ({
      ...exerciseResponse(state.exercises.get(link.exercise_id)),
      order_index: link.order_index ?? idx + 1,
      mc_group_id: link.mc_group_id ?? null,
      sub_index: link.sub_index ?? null,
      version_id: link.version_id ?? fallbackVersion,
    }));
    const mcGroups = (state.mcGroups.get(exam.id) ?? []).map((group) =>
      withDefaults(
        {
          title: 'Grundlagen',
          scoring_text: '',
          order_index: 1,
          exam_id: exam.id,
          version_id: fallbackVersion,
          member_ids: exercises
            .filter((ex) => ex.mc_group_id === group.id)
            .sort((a, b) => (a.sub_index ?? 0) - (b.sub_index ?? 0))
            .map((ex) => ex.id),
        },
        group,
      ),
    );
    return {
      teacher_id: FAKE_TEACHER_ID,
      compilation_status: 'pending',
      latex_template: '',
      topic: null,
      pseudonym_version: 1,
      ...exam,
      versions: versionsOfExam(exam),
      exercises,
      mc_groups: mcGroups,
    };
  }

  /** Writes the exam's MC groups, minting ids for groups sent without one; returns the ids that exist afterwards. */
  function setMcGroups(examId: string, groups: any[]): Set<string> {
    const stored = groups.map((group) => ({ ...group, id: group.id ?? uuid() }));
    state.mcGroups.set(examId, stored);
    return new Set(stored.map((group) => group.id));
  }

  /** Collapses repeated exercise ids per version; the entry carrying MC group membership wins (`_dedupe_exercise_links`). */
  function dedupeLinks(links: Link[], fallbackVersion: string): Link[] {
    const kept = new Map<string, Link>();
    for (const link of links) {
      const key = `${link.version_id ?? fallbackVersion}\u0000${link.exercise_id}`;
      const existing = kept.get(key);
      if (!existing || (existing.mc_group_id == null && link.mc_group_id != null)) kept.set(key, link);
    }
    return [...kept.values()];
  }

  /** Validates and normalises incoming links; `error` is set when one is unusable. */
  function resolveLinks(links: Link[], groupIds: Set<string>, versions: any[]): { links: Link[]; error: FakeResponse | null } {
    const out: Link[] = [];
    const versionIds = new Set(versions.map((v) => v.id));
    const fallbackVersion = versions[0].id;
    for (const link of dedupeLinks(links, fallbackVersion)) {
      if (!state.exercises.has(link.exercise_id)) return { links: [], error: notFound('Referenced exercise not found.') };
      if (link.version_id != null && !versionIds.has(link.version_id)) {
        return { links: [], error: fail(400, 'Unknown version_id for this exam.', 'ERR_BAD_REQUEST') };
      }
      if (link.mc_group_id != null && !groupIds.has(link.mc_group_id)) {
        return { links: [], error: fail(400, 'Unknown mc_group_id for this exam.', 'ERR_BAD_REQUEST') };
      }
      out.push({
        exercise_id: link.exercise_id,
        order_index: link.order_index ?? out.length + 1,
        mc_group_id: link.mc_group_id ?? null,
        sub_index: link.sub_index ?? null,
        version_id: link.version_id ?? fallbackVersion,
      });
    }
    return { links: out, error: null };
  }

  function createExam(body: any): FakeResponse {
    const id = body.id ?? uuid();
    if (state.exams.has(id)) return conflict('An exam with this id already exists.');
    const { exercise_links, exercise_ids, exercises: inline, mc_groups, versions: _versions, page_breaks, ...fields } = body;
    const versions = versionsFrom(body, page_breaks);

    const groupIds = setMcGroups(id, mc_groups ?? []);
    let links: Link[] = [];
    if (exercise_links?.length) {
      const resolved = resolveLinks(exercise_links, groupIds, versions);
      if (resolved.error) {
        state.mcGroups.delete(id);
        return resolved.error;
      }
      links = resolved.links;
    } else if (exercise_ids?.length) {
      const resolved = resolveLinks(
        exercise_ids.map((exerciseId: string, idx: number) => ({ exercise_id: exerciseId, order_index: idx + 1 })),
        groupIds,
        versions,
      );
      if (resolved.error) {
        state.mcGroups.delete(id);
        return resolved.error;
      }
      links = resolved.links;
    }

    // Inline exercises are created and linked after the library ones.
    for (const spec of inline ?? []) {
      if (spec.mc_group_id != null && !groupIds.has(spec.mc_group_id)) {
        state.mcGroups.delete(id);
        return fail(400, 'Unknown mc_group_id for this exam.', 'ERR_BAD_REQUEST');
      }
      const group = resolveGroup(undefined, spec);
      const withheld = spec.code_withheld ?? false;
      const exercise = addExercise(group, {
        ...spec,
        id: undefined,
        latex_body: withheld ? null : (spec.latex_body ?? ''),
        code_withheld: withheld,
        max_points: spec.latex_body ? parseExerciseScore(spec.latex_body) : (spec.max_points ?? 0),
      });
      links.push({
        exercise_id: exercise.id,
        order_index: links.length + 1,
        mc_group_id: spec.mc_group_id ?? null,
        sub_index: spec.sub_index ?? null,
        version_id: versions[0].id,
      });
    }

    state.exams.set(id, { ...fields, versions, topic: normalizeTopic(fields.topic), id, created_at: now() });
    applyPageCodeRule(state.exams.get(id));
    state.links.set(id, links);
    return created(examResponse(state.exams.get(id)));
  }

  /** A PATCH's `versions`, or an older client's `page_breaks`, which is the first version's. */
  function updateVersions(exam: any, versions: unknown, page_breaks: unknown): FakeResponse | undefined {
    if (versions == null) {
      if (page_breaks !== undefined) exam.versions = versionsOfExam(exam).map((v, idx) => (idx === 0 ? { ...v, page_breaks: page_breaks ?? null } : v));
      return undefined;
    }
    if (!Array.isArray(versions) || versions.length === 0) return fail(400, 'An exam needs at least one version.', 'ERR_BAD_REQUEST');
    exam.versions = versionsFrom({ versions }, null);
    // A dropped version takes its links along.
    const kept = new Set(exam.versions.map((v: any) => v.id));
    state.links.set(exam.id, (state.links.get(exam.id) ?? []).filter((link) => !link.version_id || kept.has(link.version_id)));
    return undefined;
  }

  function updateExam(id: string, body: any): FakeResponse {
    const exam = state.exams.get(id)!;
    const { exercise_links, exercise_ids, exercises: _inline, mc_groups, archived, versions, page_breaks, ...fields } = body ?? {};
    const refused = updateVersions(exam, versions, page_breaks);
    if (refused) return refused;
    // Overview flags (issue #252): `archived` sets the date once, like the backend.
    if (archived != null) exam.archived_at = archived ? (exam.archived_at ?? now()) : null;

    let groupIds = new Set((state.mcGroups.get(id) ?? []).map((group) => group.id));
    if (mc_groups != null) {
      // Links are detached before the groups are replaced, so members never vanish with a group.
      state.links.set(
        id,
        (state.links.get(id) ?? []).map((link) => ({ ...link, mc_group_id: null, sub_index: null })),
      );
      groupIds = setMcGroups(id, mc_groups);
    }
    const incoming: Link[] | undefined =
      exercise_links ?? exercise_ids?.map((exerciseId: string, idx: number) => ({ exercise_id: exerciseId, order_index: idx + 1 }));
    if (incoming != null) {
      const resolved = resolveLinks(incoming, groupIds, versionsOfExam(exam));
      if (resolved.error) return resolved.error;
      state.links.set(id, resolved.links);
    }

    for (const [key, value] of Object.entries(fields)) if (value != null && key !== 'id') exam[key] = value;
    // Unlike the other fields, null or blank clears the topic and only an absent key keeps it.
    if ('topic' in fields) exam.topic = normalizeTopic(fields.topic);
    applyPageCodeRule(exam);
    return ok(examResponse(exam));
  }

  /** `duplicate_exam`: header, MC groups (new ids) and links; never results (issue #121). */
  function duplicateExam(id: string, body: any): FakeResponse {
    const source = state.exams.get(id)!;
    const copyId = uuid();
    const groupMap = new Map<string, string>();
    const groups = (state.mcGroups.get(id) ?? []).map((group) => {
      const next = { ...group, id: uuid() };
      groupMap.set(group.id, next.id);
      return next;
    });
    state.mcGroups.set(copyId, groups);
    // Fresh version ids; links and breaks follow them.
    const versionMap = new Map<string, string>(versionsOfExam(source).map((v) => [v.id, uuid()]));
    state.links.set(
      copyId,
      (state.links.get(id) ?? []).map((link) => ({
        ...link,
        version_id: link.version_id ? (versionMap.get(link.version_id) ?? link.version_id) : undefined,
        mc_group_id: link.mc_group_id ? (groupMap.get(link.mc_group_id) ?? null) : null,
      })),
    );
    state.exams.set(copyId, {
      ...structuredClone(source),
      id: copyId,
      title: `${source.title} (Kopie)`,
      versions: versionsOfExam(source).map((v) => ({
        ...v,
        id: versionMap.get(v.id),
        page_breaks: v.page_breaks?.map((item: string) => groupMap.get(item) ?? item) ?? null,
      })),
      retention_until: body?.retention_until ?? source.retention_until,
      pseudonym_version: body?.pseudonym_version ?? 1,
      compilation_status: 'pending',
      created_at: now(),
    });
    return created(examResponse(state.exams.get(copyId)));
  }

  function deleteExam(id: string): FakeResponse {
    for (const sub of state.submissions.get(id) ?? []) state.scores.delete(sub.id);
    for (const map of [state.exams, state.links, state.mcGroups, state.students, state.submissions]) map.delete(id);
    return noContent();
  }

  /* ------------------------------------------------------------------------ */
  /* Results (all-server): students, submissions, scores                       */
  /* ------------------------------------------------------------------------ */

  /** The exam's pseudonym version (issue #177): what its rows report, and what a write must match. */
  const versionOf = (examId: string): number => state.exams.get(examId)?.pseudonym_version ?? 1;
  const wrongVersion = (examId: string, body: any) =>
    (body?.pseudonym_version ?? 1) !== versionOf(examId)
      ? fail(422, "This exam's pseudonyms were re-keyed; reload the page and try again.", 'ERR_PSEUDONYM_VERSION')
      : undefined;

  const studentResponse = (student: any) => ({
    pseudonym_hmac: student.pseudonym_hmac,
    exam_id: student.exam_id,
    pii_ciphertext_b64: student.pii_ciphertext_b64,
    iv_b64: student.iv_b64,
    encryption_salt_b64: student.encryption_salt_b64,
    pseudonym_version: versionOf(student.exam_id),
  });

  /** `GET /exams/{id}/pseudonyms` and `POST …/rekey`, as `services/pseudonyms.py` does them. */
  function pseudonyms(method: string, examId: string, rest: string[], body: any): Handled {
    const values = () => [
      ...new Set([
        ...(state.students.get(examId) ?? []).map((row) => row.pseudonym_hmac),
        ...(state.submissions.get(examId) ?? []).map((row) => row.pseudonym_hmac),
      ]),
    ];
    if (method === 'GET' && rest.length === 0) return ok({ pseudonym_version: versionOf(examId), values: values().sort((a, b) => a.localeCompare(b)) });
    if (method !== 'POST' || rest[0] !== 'rekey') return undefined;
    const exam = state.exams.get(examId)!;
    if (versionOf(examId) === body.to_version) return ok({ changed: false, pseudonym_version: body.to_version, renamed: 0 });
    if (versionOf(examId) !== body.from_version) return conflict('The exam\'s pseudonym version changed meanwhile.');
    const renames = new Map<string, string>((body.pairs ?? []).map((p: any) => [p.old, p.new]));
    if (values().some((v) => !renames.has(v))) return fail(422, 'The pairs do not cover every pseudonym of the exam.', 'ERR_PSEUDONYM_PAIRS');
    for (const row of [...(state.students.get(examId) ?? []), ...(state.submissions.get(examId) ?? [])]) {
      row.pseudonym_hmac = renames.get(row.pseudonym_hmac) ?? row.pseudonym_hmac;
    }
    exam.pseudonym_version = body.to_version;
    return ok({ changed: true, pseudonym_version: body.to_version, renamed: values().length });
  }

  function students(method: string, examId: string, rest: string[], body: any): Handled {
    const [hmac] = rest;
    const rows = state.students.get(examId) ?? [];
    if (!hmac) {
      if (method === 'GET') return ok(rows.map(studentResponse));
      if (method === 'POST') {
        const refused = wrongVersion(examId, body);
        if (refused) return refused;
        // Upsert on (exam, pseudonym): the same pupil scanned twice must not duplicate.
        const record = {
          pseudonym_hmac: body.pseudonym_hmac,
          exam_id: examId,
          pii_ciphertext_b64: body.pii_ciphertext_b64,
          iv_b64: body.iv_b64,
          encryption_salt_b64: body.encryption_salt_b64,
        };
        const at = rows.findIndex((row) => row.pseudonym_hmac === record.pseudonym_hmac);
        if (at >= 0) rows[at] = record;
        else rows.push(record);
        state.students.set(examId, rows);
        return created(studentResponse(record));
      }
      return undefined;
    }
    if (method !== 'DELETE') return undefined;
    if (!rows.some((row) => row.pseudonym_hmac === hmac)) return notFound('Student identity not found.');
    state.students.set(examId, rows.filter((row) => row.pseudonym_hmac !== hmac));
    // Erasure cascades to the pupil's submissions and their scores.
    const doomed = (state.submissions.get(examId) ?? []).filter((sub) => sub.pseudonym_hmac === hmac);
    for (const sub of doomed) state.scores.delete(sub.id);
    state.submissions.set(
      examId,
      (state.submissions.get(examId) ?? []).filter((sub) => sub.pseudonym_hmac !== hmac),
    );
    return noContent();
  }

  // Like the backend (issue #414): a list carries scans and annotation layers only when asked; a single read or a write answers whole.
  const submissionResponse = (sub: any, withScan: boolean, withAnnotations = true) => ({
    id: sub.id,
    exam_id: sub.exam_id,
    pseudonym_hmac: sub.pseudonym_hmac,
    pseudonym_version: versionOf(sub.exam_id),
    total_score: sub.total_score ?? null,
    scan_ciphertext_b64: withScan ? (sub.scan_ciphertext_b64 ?? null) : null,
    scan_iv_b64: withScan ? (sub.scan_iv_b64 ?? null) : null,
    annotation_ciphertext_b64: withAnnotations ? (sub.annotation_ciphertext_b64 ?? null) : null,
    // Like the backend: the IV stays when the layer is left out (the grading save's compare-and-set needs it).
    annotation_iv_b64: sub.annotation_iv_b64 ?? null,
    created_at: sub.created_at,
    has_scan: Boolean(sub.scan_ciphertext_b64),
    has_annotations: Boolean(sub.annotation_ciphertext_b64),
  });

  const scoreResponse = (row: any) => ({ ...row });

  function putScores(examId: string, submissionId: string, body: any): FakeResponse {
    const items: any[] = body?.scores ?? [];
    const linked = new Set((state.links.get(examId) ?? []).map((link) => link.exercise_id));
    if (items.some((item) => !linked.has(item.exercise_id))) {
      return notFound('One or more exercises are not part of this exam.');
    }
    const rows = state.scores.get(submissionId) ?? [];
    for (const item of items) {
      // Keyed on (submission, exercise), never on the client's id: a replay updates in place.
      const existing = rows.find((row) => row.exercise_id === item.exercise_id);
      const fields = {
        payload_ciphertext_b64: item.payload_ciphertext_b64 ?? null,
        payload_iv_b64: item.payload_iv_b64 ?? null,
        updated_at: now(),
      };
      if (existing) Object.assign(existing, fields);
      else rows.push({ id: item.id ?? uuid(), submission_id: submissionId, exercise_id: item.exercise_id, ...fields });
    }
    state.scores.set(submissionId, rows);
    return ok(rows.map(scoreResponse));
  }

  function scoreRoutes(method: string, examId: string, submissionId: string, rest: string[], body: any): Handled {
    const [exerciseId] = rest;
    if (!exerciseId) {
      if (method === 'GET') return ok((state.scores.get(submissionId) ?? []).map(scoreResponse));
      if (method === 'PUT') return putScores(examId, submissionId, body);
      return undefined;
    }
    if (method !== 'DELETE') return undefined;
    state.scores.set(
      submissionId,
      (state.scores.get(submissionId) ?? []).filter((row) => row.exercise_id !== exerciseId),
    );
    return noContent();
  }

  /** POST of a submission: placeholder identity for an unknown pseudonym, then upsert by id. */
  function upsertSubmission(examId: string, rows: any[], body: any): FakeResponse {
    const refused = wrongVersion(examId, body);
    if (refused) return refused;
    // A submission for an unknown pseudonym gets a placeholder identity, as the real endpoint does.
    const identities = state.students.get(examId) ?? [];
    if (!identities.some((row) => row.pseudonym_hmac === body.pseudonym_hmac)) {
      identities.push({
        pseudonym_hmac: body.pseudonym_hmac,
        exam_id: examId,
        pii_ciphertext_b64: 'AA==',
        iv_b64: 'AAAAAAAAAAAAAAAA',
        encryption_salt_b64: 'AAAAAAAAAAAAAAAAAAAAAA==',
      });
      state.students.set(examId, identities);
    }
    const existing = body.id ? rows.find((sub) => sub.id === body.id) : undefined;
    if (existing) {
      mergeSubmission(existing, body);
      return created(submissionResponse(existing, true));
    }
    const sub = {
      id: body.id ?? uuid(),
      exam_id: examId,
      pseudonym_hmac: body.pseudonym_hmac,
      total_score: body.total_score ?? null,
      scan_ciphertext_b64: body.scan_ciphertext_b64 ?? null,
      scan_iv_b64: body.scan_iv_b64 ?? null,
      annotation_ciphertext_b64: body.annotation_ciphertext_b64 ?? null,
      annotation_iv_b64: body.annotation_iv_b64 ?? null,
      created_at: now(),
    };
    rows.push(sub);
    state.submissions.set(examId, rows);
    return created(submissionResponse(sub, true));
  }

  /** The submission a route names, with its exam's rows. */
  type SubmissionTarget = { examId: string; rows: any[]; sub: any; subId: string };

  /** One submission's review record (issue #226): the server answers JSON null for a submission without one. */
  function gradingReviewRoute(method: string, subId: string, body: any): Handled {
    if (method === 'GET') return ok(state.gradingReviews.get(subId) ?? null);
    if (method !== 'PUT') return undefined;
    const row = { id: state.gradingReviews.get(subId)?.id ?? body.id ?? `review-${subId}`, submission_id: subId, payload_ciphertext_b64: body.payload_ciphertext_b64, payload_iv_b64: body.payload_iv_b64 };
    state.gradingReviews.set(subId, row);
    return ok(row);
  }

  /** The submission itself: read (with or without its scan) or delete. */
  function submissionRecordRoute(method: string, { examId, rows, sub, subId }: SubmissionTarget, query: URLSearchParams): Handled {
    if (method === 'GET') return ok({ ...submissionResponse(sub, query.get('include_scan') !== 'false'), scan_iv_b64: sub.scan_iv_b64 ?? null });
    if (method !== 'DELETE') return undefined;
    state.scores.delete(subId);
    state.submissions.set(examId, rows.filter((row) => row !== sub));
    return noContent();
  }

  function submissionById(method: string, target: SubmissionTarget, action: string | undefined, more: string[], body: any, query: URLSearchParams): Handled {
    const { examId, sub, subId } = target;
    if (!action) return submissionRecordRoute(method, target, query);
    if (action === 'scan' && method === 'GET') return scanBytesRoute(sub);
    if (action === 'score' && method === 'PATCH') {
      if (typeof body?.total_score === 'number' && body.total_score < 0) {
        return fail(422, 'total_score must be greater than or equal to 0', 'ERR_VALIDATION');
      }
      sub.total_score = body?.total_score ?? null;
      return ok(submissionResponse(sub, false));
    }
    if (action === 'grading' && method === 'DELETE') {
      sub.total_score = null;
      sub.annotation_ciphertext_b64 = null;
      sub.annotation_iv_b64 = null;
      state.scores.delete(subId);
      return noContent();
    }
    if (action === 'scores') return scoreRoutes(method, examId, subId, more, body);
    if (action === 'grading-review') return gradingReviewRoute(method, subId, body);
    return undefined;
  }

  function submissions(method: string, examId: string, rest: string[], query: URLSearchParams, body: any): Handled {
    const [subId, action, ...more] = rest;
    const rows = state.submissions.get(examId) ?? [];

    if (!subId) {
      if (method === 'GET') {
        const withAnnotations = query.get('include_annotations') === 'true';
        return ok(rows.map((sub) => submissionResponse(sub, false, withAnnotations)));
      }
      return method === 'POST' ? upsertSubmission(examId, rows, body) : undefined;
    }

    const sub = rows.find((row) => row.id === subId);
    if (!sub) return notFound('Submission not found.');
    return submissionById(method, { examId, rows, sub, subId }, action, more, body, query);
  }

  /** Pinned OMR templates (issue #239): a known hash keeps its first pin and only bumps `last_pinned_at`, like the backend. */
  function omrPins(method: string, examId: string, rest: string[], body: any): Handled {
    const pins = state.omrPins.get(examId) ?? [];
    const [hash] = rest;
    if (!hash) return method === 'GET' ? ok(pins) : undefined;
    const existing = pins.find((p) => p.layout_hash === hash);
    if (method === 'PUT') {
      const now = new Date().toISOString();
      if (existing) {
        existing.last_pinned_at = now;
        return ok(existing);
      }
      const row = { layout_hash: hash, source: body?.source, pinned_at: now, last_pinned_at: now, payload_ciphertext_b64: body?.payload_ciphertext_b64, payload_iv_b64: body?.payload_iv_b64 };
      state.omrPins.set(examId, [row, ...pins]);
      return ok(row);
    }
    if (method === 'DELETE') {
      if (!existing) return notFound('Pin not found.');
      state.omrPins.set(examId, pins.filter((p) => p !== existing));
      return noContent();
    }
    return undefined;
  }

  function examStatistics(method: string, id: string, rest: string[], body: any): Handled {
    if (rest.length !== 0) return undefined;
    if (method === 'GET') return ok(state.statistics.get(id) ?? null);
    if (method === 'PUT') {
      const prev = state.statistics.get(id);
      const row = { id: prev?.id ?? crypto.randomUUID(), exam_id: id, keep_after_exam_delete: prev?.keep_after_exam_delete ?? true, computed_at: body?.computed_at, updated_at: new Date().toISOString(), payload_ciphertext_b64: body?.payload_ciphertext_b64, payload_iv_b64: body?.payload_iv_b64 };
      state.statistics.set(id, row);
      return ok(row);
    }
    return undefined;
  }

  function examScores(id: string): FakeResponse {
    const live = new Set((state.submissions.get(id) ?? []).map((row) => row.id));
    return ok([...live].flatMap((subId) => (state.scores.get(subId) ?? []).map(scoreResponse)));
  }

  /** `GET /exams/summaries` (issue #414): the exam without LaTeX, exercises and MC groups, plus counts; no result links in the fake. */
  function examSummary(exam: any) {
    const { latex_template: _latex, exercises, mc_groups: _groups, ...rest } = examResponse(exam);
    const subs = state.submissions.get(exam.id) ?? [];
    const scores: number[] = subs.map((row) => row.total_score).filter((v): v is number => typeof v === 'number');
    return {
      ...rest,
      exercise_count: exercises.length,
      student_count: (state.students.get(exam.id) ?? []).length,
      submission_count: subs.length,
      graded_count: scores.length,
      avg_score: scores.length ? scores.reduce((a, b) => a + b, 0) / scores.length : null,
      open_objection_count: 0,
      review_record_count: subs.filter((row) => state.gradingReviews.has(row.id)).length,
      unflagged_reply_count: 0,
    };
  }

  function exams(method: string, parts: string[], query: URLSearchParams, body: any): Handled {
    const [, id, sub, ...rest] = parts;
    if (id === 'summaries' && !sub && method === 'GET') return ok([...state.exams.values()].map(examSummary));
    if (!id) {
      if (method === 'GET') return ok([...state.exams.values()].map(examResponse));
      if (method === 'POST') return createExam(body);
      return undefined;
    }
    const exam = state.exams.get(id);
    if (!exam) return notFound('Exam not found');
    if (!sub) return oneExam(method, exam, body);
    return examPart(method, exam, [sub, ...rest], query, body) ?? shareAndDeliveryStubs(method, sub, rest);
  }

  function oneExam(method: string, exam: any, body: any): Handled {
    if (method === 'GET') return ok(examResponse(exam));
    if (method === 'PATCH') return updateExam(exam.id, body);
    return method === 'DELETE' ? deleteExam(exam.id) : undefined;
  }

  /** `/exams/{id}/<part>…` */
  function examPart(method: string, exam: any, [part, ...rest]: string[], query: URLSearchParams, body: any): Handled {
    const { id } = exam;
    const list = method === 'GET' && rest.length === 0;
    switch (part) {
      case 'exercises':
        return method === 'GET' ? ok(examResponse(exam).exercises) : undefined;
      case 'duplicate':
        return method === 'POST' ? duplicateExam(id, body) : undefined;
      case 'logo':
        return examLogo(method, rest, body);
      case 'omr-template-pins':
        return omrPins(method, id, rest, body);
      case 'statistics':
        return examStatistics(method, id, rest, body);
      case 'students':
        return students(method, id, rest, body);
      case 'submissions':
        return submissions(method, id, rest, query, body);
      case 'pseudonyms':
        return pseudonyms(method, id, rest, body);
      case 'scores':
        return list ? examScores(id) : undefined;
      case 'grading-reviews':
        return list ? gradingReviewsOf(id) : undefined;
      default:
        return undefined;
    }
  }

  function gradingReviewsOf(examId: string): FakeResponse {
    const mine = new Set((state.submissions.get(examId) ?? []).map((row) => row.id));
    return ok([...state.gradingReviews.values()].filter((row) => mine.has(row.submission_id)));
  }

  /* ------------------------------------------------------------------------ */
  /* Admin (account management)                                                */
  /* ------------------------------------------------------------------------ */

  const MAINTENANCE_IDLE = () => ({ phase: 'none', kind: null, downtime_class: null, revision: null, first_warning_at: null, second_warning_at: null, starts_at: null, server_time: new Date().toISOString() });

  function adminUsers(method: string, id: string | undefined, action: string | undefined, query: URLSearchParams, body: any): Handled {
    if (method === 'GET' && !id) {
      const status = query.get('status') ?? 'all';
      const items = state.adminUsers.filter((u) => userMatchesStatus(u, status));
      return ok({ items, total: items.length });
    }
    const user = state.adminUsers.find((u) => u.id === id);
    if (!user) return fail(404, 'User not found.', 'ERR_NOT_FOUND');
    if (method === 'POST' && action === 'approve') {
      Object.assign(user, { approved_at: new Date().toISOString(), registration_note: null, features: body.features });
      return ok(user);
    }
    if (method === 'POST' && action === 'reject') {
      state.adminUsers = state.adminUsers.filter((u) => u.id !== id);
      return noContent();
    }
    if (method === 'DELETE' && !action) {
      if (user.approved_at === null) return fail(409, 'This account is waiting for approval.', 'ERR_ACCOUNT_PENDING');
      state.adminUsers = state.adminUsers.filter((u) => u.id !== id);
      return noContent();
    }
    if (method === 'PATCH' && action === 'features') {
      user.features = { ...user.features, ...body };
      return ok(user);
    }
    if (method === 'POST' && action === 'reset-password') return ok({ message: 'sent', user_id: id, password_reset_sent: true });
    return undefined;
  }

  function adminDomains(method: string, id: string | undefined, body: any): Handled {
    if (method === 'GET') return ok(state.adminDomains);
    if (method === 'POST') {
      const row = { id: crypto.randomUUID(), domain: String(body.domain).toLowerCase(), features: body.features, created_at: new Date().toISOString() };
      state.adminDomains.push(row);
      return ok(row);
    }
    const row = state.adminDomains.find((d) => d.id === id);
    if (!row) return fail(404, 'Domain not found.', 'ERR_NOT_FOUND');
    if (method === 'PATCH') {
      row.features = { ...row.features, ...body };
      return ok(row);
    }
    if (method === 'DELETE') {
      state.adminDomains = state.adminDomains.filter((d) => d.id !== id);
      return noContent();
    }
    return undefined;
  }

  function admin(method: string, parts: string[], query: URLSearchParams, body: any): Handled {
    const [, resource, id, action] = parts;
    if (state.role !== 'admin') return fail(403, 'Admin role required.', 'ERR_FORBIDDEN');
    if (resource === 'users') {
      const handled = adminUsers(method, id, action, query, body);
      if (handled) return handled;
    }
    if (resource === 'allowed-domains') {
      const handled = adminDomains(method, id, body);
      if (handled) return handled;
    }
    // The reports and maintenance tabs: nothing reported, no window open.
    if (resource === 'layout-reports' && method === 'GET' && !id) return ok({ items: [], total: 0, open_count: 0 });
    if (resource === 'maintenance' && method === 'GET' && !id) {
      return ok({
        status: MAINTENANCE_IDLE(),
        backup_wanted: false,
        backup_state: null,
        backup_file: null,
        backup_finished_at: null,
        offsite_state: null,
        counts: { online: 1, warned: 0, ready: 0 },
      });
    }
    return undefined;
  }

  /* ------------------------------------------------------------------------ */
  /* Dispatch                                                                  */
  /* ------------------------------------------------------------------------ */

  /** Polled by every page (issue #130): never a maintenance window here. */
  function maintenanceRoute(verb: string, parts: string[]): Handled {
    if (verb === 'GET' && parts.length === 1) return ok(MAINTENANCE_IDLE());
    if (verb === 'POST' && parts[1] === 'ready') return noContent();
    return undefined;
  }

  /** The student's session-less open (issue #207): a wrong lookup answers 404 like an unknown share. */
  function sharesRoute(verb: string, parts: string[], payload: any): Handled {
    const share = state.resultShares.get(parts[1] ?? '');
    if (!share || share.lookupB64 !== payload.lookup_b64) return verb === 'POST' ? fail(404, 'Share not found', 'ERR_NOT_FOUND') : undefined;
    if (verb !== 'POST') return undefined;
    if (parts[2] === 'open' && parts.length === 3) return ok(share.content);
    // The student's objection (issue #226): kept on the share, replaced by a new submit, dropped by a withdraw.
    if (parts[2] === 'review' && parts.length === 3) {
      share.content.review = { objection_iv_b64: payload.iv_b64, objection_ct_b64: payload.ciphertext_b64, submitted_at: now(), opened_at: null, reply_iv_b64: null, reply_ct_b64: null, replied_at: null };
      return noContent();
    }
    if (parts[2] === 'review' && parts[3] === 'withdraw') {
      share.content.review = null;
      return noContent();
    }
    return undefined;
  }

  /** Kept exam statistics (issue #238): the list, the keep flag and deletes by record id. */
  function statisticsRoute(verb: string, parts: string[], payload: any): Handled {
    const row = [...state.statistics.values()].find((r) => r.id === parts[1]);
    if (verb === 'GET' && parts.length === 1) return ok([...state.statistics.values()]);
    if (!row) return parts.length === 2 ? notFound('Statistics not found.') : undefined;
    if (verb === 'PATCH') return ok(Object.assign(row, { keep_after_exam_delete: Boolean(payload.keep_after_exam_delete) }));
    if (verb === 'DELETE') {
      state.statistics.delete(row.exam_id);
      return noContent();
    }
    return undefined;
  }

  /** Courses (issue #374): plain titles plus sealed details, create-only POST, PATCH, DELETE with the exam link cleared. */
  function createCourse(payload: any): FakeResponse {
    if (state.courses.has(payload.id)) return fail(409, 'A course with this id already exists.', 'ERR_COURSE_EXISTS');
    const now = new Date().toISOString();
    const row = { id: payload.id, title: payload.title, archived_at: payload.archived ? now : null, details: payload.details ?? null, created_at: now, updated_at: now };
    state.courses.set(row.id, row);
    return ok(row);
  }

  function deleteCourse(row: any): FakeResponse {
    state.courses.delete(row.id);
    dropEnrolments((e) => e.course_id === row.id);
    dropNotes((n) => n.course_id === row.id);
    for (const [id, item] of state.gradeItems) if (item.course_id === row.id) state.gradeItems.delete(id);
    dropGrades((g) => !state.gradeItems.has(g.item_id));
    for (const exam of state.exams.values()) if (exam.course_id === row.id) exam.course_id = null;
    return noContent();
  }

  function dropEnrolments(matches: (e: any) => boolean): void {
    for (const [id, e] of state.enrolments) if (matches(e)) state.enrolments.delete(id);
  }

  function dropNotes(matches: (n: any) => boolean): void {
    for (const [id, n] of state.participationNotes) if (matches(n)) state.participationNotes.delete(id);
  }

  function dropGrades(matches: (g: any) => boolean): void {
    for (const [id, g] of state.gradeEntries) if (matches(g)) state.gradeEntries.delete(id);
  }

  function coursesRoute(verb: string, parts: string[], payload: any): Handled {
    if (verb === 'GET' && parts.length === 1) return ok([...state.courses.values()]);
    if (verb === 'POST' && parts.length === 1) return createCourse(payload);
    const row = state.courses.get(parts[1]);
    if (!row) return notFound('Course not found.');
    if (verb === 'PATCH') return patchCourse(row, payload);
    if (verb === 'DELETE') return deleteCourse(row);
    return undefined;
  }

  /** Persistent students and enrolments (issue #374): sealed rows upserted by id. */
  function rosterRoute(verb: string, parts: string[], payload: any): Handled {
    const tables: Record<string, Map<string, any>> = { students: state.rosterStudents, enrolments: state.enrolments };
    const table = tables[parts[1]];
    const id = parts[2];
    if (!table) return undefined;
    if (verb === 'GET' && !id) return ok([...table.values()]);
    if (!id) return undefined;
    if (verb === 'PUT') {
      const row = { ...payload, id, updated_at: new Date().toISOString() };
      table.set(id, row);
      return ok(row);
    }
    if (verb !== 'DELETE') return undefined;
    table.delete(id);
    if (table === state.rosterStudents) {
      dropEnrolments((e) => e.student_id === id);
      dropNotes((n) => n.student_id === id);
      dropGrades((g) => g.student_id === id);
    }
    return noContent();
  }

  /** Participation notes (issue #389): compare-and-set upserts (412 on a stale or erased row), filtered lists, permanent-only deletes. */
  function participationRoute(verb: string, parts: string[], searchParams: URLSearchParams, payload: any): Handled {
    if (parts[1] !== 'notes') return undefined;
    const id = parts[2];
    if (verb === 'GET' && !id) {
      const course = searchParams.get('course_id');
      const student = searchParams.get('student_id');
      return ok([...state.participationNotes.values()].filter((n) => (!course || n.course_id === course) && (!student || n.student_id === student)));
    }
    if (!id) return undefined;
    const stored = state.participationNotes.get(id);
    if (verb === 'PUT') {
      if (stored && (stored.course_id !== payload.course_id || stored.student_id !== payload.student_id)) return notFound('Participation note not found.');
      const { expected_updated_at: expected, ...fields } = payload;
      if (expected && stored?.updated_at !== expected) return fail(412, 'The row changed since it was read.', 'ERR_SEALED_ROW_STALE');
      const at = new Date().toISOString();
      const row = { ...fields, id, created_at: stored?.created_at ?? at, updated_at: at };
      state.participationNotes.set(id, row);
      return ok(row);
    }
    if (verb !== 'DELETE') return undefined;
    if (searchParams.get('permanent') !== 'true') return fail(422, 'Participation notes are erased permanently only.', 'ERR_PERMANENT_REQUIRED');
    if (!stored) return notFound('Participation note not found.');
    if (Date.now() - Date.parse(stored.created_at) > 105 * 60_000) return fail(422, 'Only a fresh participation note can be erased.', 'ERR_NOTE_NOT_FRESH');
    state.participationNotes.delete(id);
    return noContent();
  }

  /** Gradebook items and grades (issue #375): sealed rows upserted by id, listed per course. */
  /** Criterion sheets (issue #387): own library only; the shared list is empty. */
  function criterionSheetsRoute(verb: string, parts: string[], payload: any): Handled {
    if (verb === 'GET' && parts.length === 1) return ok([...state.criterionSheets.values()]);
    if (verb === 'GET' && parts[1] === 'shared') return ok([]);
    if (verb === 'POST' && parts.length === 1) {
      const now = new Date().toISOString();
      const row = { id: payload?.id ?? uuid(), name: payload?.name, content: payload?.content, is_public: false, copied_from_id: null, update_available: null, created_at: now, updated_at: now };
      state.criterionSheets.set(row.id, row);
      return created(row);
    }
    const row = state.criterionSheets.get(parts[1]);
    if (!row) return notFound('Criterion sheet not found.');
    if (verb === 'GET' && parts.length === 2) return ok(row);
    if (verb === 'PATCH' && parts.length === 2) {
      Object.assign(row, payload, { updated_at: new Date().toISOString() });
      return ok(row);
    }
    if (verb === 'PUT' && parts[2] === 'sharing') {
      row.is_public = !!payload?.shared;
      return ok(row);
    }
    if (verb === 'DELETE' && parts.length === 2) {
      state.criterionSheets.delete(row.id);
      return noContent();
    }
    return undefined;
  }

  function gradebookRoute(verb: string, parts: string[], searchParams: URLSearchParams, payload: any): Handled {
    const tables: Record<string, Map<string, any>> = { items: state.gradeItems, entries: state.gradeEntries };
    const table = tables[parts[1]];
    const id = parts[2];
    if (!table) return undefined;
    if (verb === 'GET' && !id) {
      const course = searchParams.get('course_id');
      const inCourse = (row: any) => (table === state.gradeItems ? row.course_id : state.gradeItems.get(row.item_id)?.course_id) === course;
      return ok([...table.values()].filter((row) => !course || inCourse(row)));
    }
    if (!id) return undefined;
    if (verb === 'PUT') {
      const row = { ...payload, id, updated_at: new Date().toISOString() };
      table.set(id, row);
      return ok(row);
    }
    if (verb !== 'DELETE') return undefined;
    table.delete(id);
    if (table === state.gradeItems) for (const [eid, e] of state.gradeEntries) if (e.item_id === id) state.gradeEntries.delete(eid);
    return noContent();
  }

  /** No TeX engine here: every job answers the same blank three-page A4 PDF (the Layout step's sample, issue #272). */
  function compileRoute(verb: string, parts: string[], payload: any): Handled {
    if (parts[1] !== 'latex' || parts[2] !== 'jobs') return undefined;
    if (verb === 'POST' && parts.length === 3) {
      const id = uuid();
      compileJobs.set(id, { latex: String(payload?.latex ?? ''), synctex: Boolean(payload?.return_synctex) });
      return ok({ job_id: id });
    }
    return verb === 'GET' && parts.length === 4 ? compileAnswer(compileJobs.get(parts[3])) : undefined;
  }

  function dispatch(verb: string, parts: string[], searchParams: URLSearchParams, payload: any): Handled {
    switch (parts[0]) {
      case 'auth':
        return auth(verb, parts, payload);
      case 'keys':
        return keys(verb, parts, payload);
      case 'user':
        return user(verb, parts, payload);
      case 'mfa':
        return mfa(verb, parts);
      case 'webauthn':
        return webauthn(verb, parts);
      case 'training':
        return training(verb, parts);
      case 'privacy':
        return privacy(verb, parts);
      case 'maintenance':
        return maintenanceRoute(verb, parts);
      case 'exams':
        return exams(verb, parts, searchParams, payload);
      case 'exercises':
        return exercises(verb, parts, searchParams, payload);
      case 'admin':
        return admin(verb, parts, searchParams, payload);
      case 'latex':
        return verb === 'GET' && parts[1] === 'template-packages' ? ok(TEMPLATE_PACKAGES) : undefined;
      case 'texlive':
      case 'latex-assets':
        return opts.texTree?.(verb, parts);
      case 'compile':
        return compileRoute(verb, parts, payload);
      case 'shares':
        return sharesRoute(verb, parts, payload);
      case 'statistics':
        return statisticsRoute(verb, parts, payload);
      case 'courses':
        return coursesRoute(verb, parts, payload);
      case 'rooms':
        return roomsRoute(verb, parts[1] && decodeURIComponent(parts[1]), payload);
      case 'roster':
        return rosterRoute(verb, parts, payload);
      case 'gradebook':
        return gradebookRoute(verb, parts, searchParams, payload);
      case 'participation':
        return participationRoute(verb, parts, searchParams, payload);
      case 'criterion-sheets':
        return criterionSheetsRoute(verb, parts, payload);
      case 'trash':
        // The fake deletes for good, so its trash lists nothing (issue #125).
        if (verb !== 'GET') return undefined;
        return parts[1] === 'results' ? trashResultsRoute(parts.slice(2)) : ok({ grace_days: 7, groups: [] });
      default:
        return undefined;
    }
  }

  function handle(method: string, rawPath: string, body?: unknown): FakeResponse {
    const verb = method.toUpperCase();
    state.requests.push(`${verb} ${rawPath}`);
    const url = new URL(rawPath, 'http://localhost');
    const parts = url.pathname.split('/').filter(Boolean);
    const handled = dispatch(verb, parts, url.searchParams, body ?? {});
    if (handled) return handled;

    state.unhandled.push(`${verb} ${rawPath}`);
    return fail(404, `No fake route for ${verb} ${rawPath}`, 'ERR_NOT_FOUND');
  }

  return { state, handle, reset };
}
