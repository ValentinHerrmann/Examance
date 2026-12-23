/** What the account may use, as the server decides it (`GET /user/capabilities`): storage mode, allowed modes, features. Render every such option from this store, never from hard-coded lists. Per-account admin switches: issues #53, #65. */

import { derived, get, writable } from 'svelte/store';
import { api } from '#lib/api/client';
import { sessionStore } from '#lib/stores/session';
import { isStorageMode, storagePolicyStore, type StorageMode } from '#lib/stores/storagePolicy';
import { DEFAULT_RETENTION_WINDOW, type RetentionWindow } from '#lib/exam/retention';
import { safeSessionStorage } from '#lib/utils/storage';

/** App modules a teacher may switch off and an admin may block (issue #219); the catalogue comes from the server (`backend/app/services/app_modules.py`). */
export type ModuleName = 'courses' | 'gradebook' | 'participation' | 'collected_grades' | 'seating_plans' | 'criterion_sheets' | 'sheet_planning' | 'team_signup' | 'grading' | 'analytics' | 'scans' | 'omr' | 'onscreen_grading' | 'result_sharing' | 'objections' | 'exam_timer';

export interface ModuleState {
  name: ModuleName;
  /** The module it sits under in the tree (its first need); null at a root. */
  parent: ModuleName | null;
  /** Every module it needs directly; all must be on. */
  needs: ModuleName[];
  /** An admin blocked it (or a module it needs): never switchable. */
  blocked: boolean;
  /** The teacher's own answer; null = never asked (reads as on). */
  choice: boolean | null;
  /** What the app shows. */
  enabled: boolean;
}

export type FeatureName = 'server_results' | 'server_latex' | 'server_latex_installed' | 'exercise_sharing' | 'result_delivery' | 'student_signup' | 'result_mail' | 'result_bounces' | 'training_donation' | 'agent_access' | 'agent_student_data';

/** Side of the grading view that holds the score panel, stamps and zoom controls (issue #328). */
export type ControlsSide = 'left' | 'right';

export interface Capabilities {
  /** The account the answer is about; null in a cache written before the server sent it. */
  accountId: string | null;
  storageMode: StorageMode | null;
  allowedStorageModes: StorageMode[];
  features: Partial<Record<FeatureName, boolean>>;
  /** The teacher paused their own exercise sharing (issue #65). */
  sharingPaused?: boolean;
  /** Remembered answer to the share question after saving (issue #263): null asks, true always shares, false never. */
  shareNewExercises?: boolean | null;
  /** Remembered answer to the share question on exam creation (issue #251): null asks, true always shares, false never asks. */
  shareNewExams?: boolean | null;
  /** Mail on a student's objection (issue #226): null and true send, false does not. */
  reviewMail?: boolean | null;
  /** Grading controls on the left (default, right-handed) or right (issue #328); absent in an older cache. */
  gradingControlsSide?: ControlsSide;
  /** Scribbling over pen marks and stamps erases them (issue #330); on unless false. */
  gradingScratchOut?: boolean;
  /** The exercise editor's preview draws pages from the engine instead of showing the exact PDF (issue #352); on unless false. */
  previewDrawnPages?: boolean;
  /** Months after which students without an active course are offered for deletion (issue #374); null = 24. */
  rosterReminderMonths?: number | null;
  /** App modules in display order (issue #219); absent in an older cache. */
  modules?: ModuleState[];
  /** Ask the teacher about modules now (never answered one, not snoozed). */
  modulesQuestion?: boolean;
  /** The server's retention window in days from today; absent in an older cache. */
  retention?: RetentionWindow;
}

const CACHE_KEY = 'bg_capabilities';

/** The account this tab is signed in as, from the sign-in response. */
function sessionAccountId(): string | null {
  return get(sessionStore).teacherId ?? null;
}

function readCache(): Capabilities | null {
  try {
    return JSON.parse(safeSessionStorage.getItem(CACHE_KEY) ?? 'null');
  } catch {
    return null;
  }
}

/** The server answered for a different account than this tab is signed in as. The access cookie is shared by every tab of the browser, so signing in as someone else in another tab swaps the account under this one. The tab must lock rather than show (or write) another account's data. */
export class AccountMismatchError extends Error {
  constructor() {
    super('The server session belongs to a different account than this tab.');
    this.name = 'AccountMismatchError';
  }
}

/** Null until loaded (or while signed out). Cached per tab so a reload offline still knows the answer; the cache is read back through `cachedCapabilities()` once the session (and so the account) is known. */
export const capabilitiesStore = writable<Capabilities | null>(null);
capabilitiesStore.subscribe((value) => {
  if (value) safeSessionStorage.setItem(CACHE_KEY, JSON.stringify(value));
});

/** This tab's last answer, only if it is about this tab's account: another account's switches never apply. */
export function cachedCapabilities(): Capabilities | null {
  const account = sessionAccountId();
  const mine = (caps: Capabilities | null) => (account && caps?.accountId === account ? caps : null);
  return mine(get(capabilitiesStore)) ?? mine(readCache());
}

interface CapabilitiesResponse {
  account_id: string;
  storage_mode: string | null;
  allowed_storage_modes: string[];
  features: Record<string, boolean>;
  sharing_paused?: boolean;
  share_new_exercises?: boolean | null;
  share_new_exams?: boolean | null;
  review_mail?: boolean | null;
  grading_controls_side?: string;
  grading_scratch_out?: boolean;
  preview_drawn_pages?: boolean;
  roster_reminder_months?: number | null;
  modules?: ModuleState[];
  modules_question?: boolean;
  retention_min_days?: number;
  retention_max_days?: number;
}

function fromResponse(res: CapabilitiesResponse): Capabilities {
  const account = sessionAccountId();
  if (account && res.account_id && res.account_id !== account) throw new AccountMismatchError();
  return {
    accountId: res.account_id ?? null,
    storageMode: isStorageMode(res.storage_mode) ? res.storage_mode : null,
    allowedStorageModes: res.allowed_storage_modes.filter(isStorageMode),
    features: res.features as Capabilities['features'],
    sharingPaused: res.sharing_paused === true,
    shareNewExercises: typeof res.share_new_exercises === 'boolean' ? res.share_new_exercises : null,
    shareNewExams: typeof res.share_new_exams === 'boolean' ? res.share_new_exams : null,
    reviewMail: typeof res.review_mail === 'boolean' ? res.review_mail : null,
    gradingControlsSide: res.grading_controls_side === 'right' ? 'right' : 'left',
    gradingScratchOut: res.grading_scratch_out !== false,
    previewDrawnPages: res.preview_drawn_pages !== false,
    rosterReminderMonths: typeof res.roster_reminder_months === 'number' ? res.roster_reminder_months : null,
    modules: Array.isArray(res.modules) ? res.modules.map((m) => ({ ...m, needs: m.needs ?? [] })) : [],
    modulesQuestion: res.modules_question === true,
    retention: {
      minDays: typeof res.retention_min_days === 'number' ? res.retention_min_days : DEFAULT_RETENTION_WINDOW.minDays,
      maxDays: typeof res.retention_max_days === 'number' ? res.retention_max_days : DEFAULT_RETENTION_WINDOW.maxDays,
    },
  };
}

/**
 * Fetches the account's capabilities; runs at every unlock and whenever the tab refocuses (`lib/db/workspace.ts`).
 * @throws on network or auth failure (callers fall back to the cache), `AccountMismatchError` when the server
 * session belongs to another account.
 */
export async function loadCapabilities(): Promise<Capabilities> {
  const caps = await fetchCapabilities();
  capabilitiesStore.set(caps);
  return caps;
}

/** An answer asked for right after a sign-in step, before the session is unlocked; read once by the next fetch. */
let prefetched: Promise<CapabilitiesResponse> | null = null;

function requestCapabilities(): Promise<CapabilitiesResponse> {
  return api.get<CapabilitiesResponse>('/user/capabilities', { silentError: true });
}

/** Asks for the capabilities in parallel with opening the vault (teachers only); the account check in `fromResponse` still runs when the answer is used. */
export function prefetchCapabilities(): void {
  const request = requestCapabilities();
  request.catch(() => {});
  prefetched = request;
}

/** `loadCapabilities` without publishing: for a caller that publishes only after its own checks pass. */
export async function fetchCapabilities(): Promise<Capabilities> {
  const early = prefetched;
  prefetched = null;
  // A failed early request is asked again rather than reported: it may have raced the session cookie.
  const res = early ? await early.catch(() => requestCapabilities()) : await requestCapabilities();
  return fromResponse(res);
}

/**
 * Records the account's storage mode on the server, compare-and-set on `expected`. Only the results
 * mover calls this, after the results have reached their new home.
 * @throws ApiError 409 when another browser changed the mode meanwhile, 403 when the mode isn't allowed.
 */
export async function saveAccountStorageMode(mode: StorageMode, expected: StorageMode | null): Promise<Capabilities> {
  const res = await api.put<CapabilitiesResponse>('/user/storage-mode', { mode, expected }, { silentError: true });
  const caps = fromResponse(res);
  capabilitiesStore.set(caps);
  return caps;
}

/** Reflects a pause/resume made by this tab without refetching. */
export function markSharingPaused(paused: boolean): void {
  capabilitiesStore.update((caps) => (caps ? { ...caps, sharingPaused: paused } : caps));
}

/** Reflects a changed share default made by this tab without refetching; `exam` is the default for new exams (issue #251). */
export function markShareDefault(value: boolean | null, kind: 'exercise' | 'exam' = 'exercise'): void {
  const field = kind === 'exam' ? 'shareNewExams' : 'shareNewExercises';
  capabilitiesStore.update((caps) => (caps ? { ...caps, [field]: value } : caps));
}

/** Saves one account preference; the server answers with the capabilities (the one save path of every switch below). */
async function saveAccountPreference(path: string, body: Record<string, unknown>, method: 'put' | 'post' = 'put'): Promise<Capabilities> {
  const caps = fromResponse(await api[method]<CapabilitiesResponse>(path, body, { silentError: true }));
  capabilitiesStore.set(caps);
  return caps;
}

/** Mail on a student's objection (issue #226). */
export const saveReviewMail = (value: boolean | null) => saveAccountPreference('/user/review-mail', { review_mail: value });

/** Grading controls on the left or right (issue #328). */
export const saveGradingControlsSide = (side: ControlsSide) =>
  saveAccountPreference('/user/grading-controls-side', { grading_controls_side: side });

/** Erasing by scribbling over marks (issue #330). */
export const saveGradingScratchOut = (on: boolean) => saveAccountPreference('/user/grading-scratch-out', { grading_scratch_out: on });

/** Drawn pages or the exact PDF in the exercise editor's preview (issue #352). */
export const savePreviewDrawnPages = (value: boolean) => saveAccountPreference('/user/preview-drawn-pages', { preview_drawn_pages: value });

/** When former students are offered for deletion (issue #374); null restores 24 months. */
export const saveRosterReminder = (months: number | null) => saveAccountPreference('/user/roster-reminder', { roster_reminder_months: months });

/** Switches app modules on or off (issue #219); the server turns parents on and children off to match. */
export const saveModuleChoices = (choices: Partial<Record<ModuleName, boolean>>) => saveAccountPreference('/user/modules', { choices });

/** "Ask me later": the module question waits two days. */
export const snoozeModuleQuestion = () => saveAccountPreference('/user/modules/snooze', {}, 'post');

/** Forgets the answer, e.g. at sign-out: the next account must never start from this one's switches. */
export function clearCapabilities(): void {
  prefetched = null;
  capabilitiesStore.set(null);
  safeSessionStorage.removeItem(CACHE_KEY);
}

/** Storage modes an account with these capabilities may choose. */
export function allowedModesFrom(caps: Capabilities | null): StorageMode[] {
  return caps?.allowedStorageModes ?? [];
}

function featuresFrom(caps: Capabilities | null): Partial<Record<FeatureName, boolean>> {
  return caps?.features ?? {};
}

/** Storage modes this account may choose. */
export const allowedStorageModes = derived(capabilitiesStore, ($c) => allowedModesFrom($c));

/** Whether this account may use a server feature. */
export function featureEnabled(name: FeatureName): boolean {
  return featuresFrom(get(capabilitiesStore))[name] === true;
}

/** Whether this server has the LaTeX container; an older cache does not say, which counts as yes. Not a permission: that is `server_latex`. */
export const serverLatexInstalled = derived(capabilitiesStore, ($c) => featuresFrom($c).server_latex_installed !== false);

export const featuresStore = derived(capabilitiesStore, ($c) => featuresFrom($c));

/** The retention window the server enforces (#466); its defaults until the capabilities are known. */
export function retentionWindow(caps: Capabilities | null = get(capabilitiesStore)): RetentionWindow {
  return caps?.retention ?? DEFAULT_RETENTION_WINDOW;
}

/** Reactive `retentionWindow`, for markup. */
export const retentionWindowStore = derived(capabilitiesStore, ($c) => retentionWindow($c));

/** The LaTeX engine actually used: the browser's preference, unless this account may not compile on the server. Every compile call site chooses its engine through this, never through the raw preference. */
export function effectiveLatexCompilation(): 'server' | 'local' {
  return get(storagePolicyStore).latexCompilation === 'server' && featureEnabled('server_latex')
    ? 'server'
    : 'local';
}

/** Reactive `effectiveLatexCompilation`, for markup. */
export const effectiveLatexStore = derived(
  [storagePolicyStore, capabilitiesStore],
  ([$policy, $caps]): 'server' | 'local' =>
    $policy.latexCompilation === 'server' && featuresFrom($caps).server_latex === true ? 'server' : 'local',
);
