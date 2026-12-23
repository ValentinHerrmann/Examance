/** Team sign-up links of a sheet use (issue #434, docs/dev/team_signup.md): open, add submitted teams to the plan, publish claims and the free students, close. The one owner of the link's crypto and API calls on the teacher's side. */

import { ApiError } from '#lib/api/client';
import { addSignupCodes, changeSignupClaims, closeSignupLink, deleteSignupSubmission, getSignupLink, putSignupLink, type SignupLinkInfo } from '#lib/api/teamSignups';
import type { CourseMember } from '#lib/courses/courseRoster';
import { sheetScopeKey, signupHandle } from '#lib/crypto/stickerKey';
import type { GradeItemRecord } from '#lib/db/schema';
import { translate } from '#lib/i18n';
import { lookupHash, lookupSecret, newShareLink, unwrapShareKey, wrapShareKey, type ShareLink } from '#lib/sharing/shareCrypto';
import { openSignup, sealSignup, signupCodeHash, signupContentKey, signupUrl } from '#lib/sharing/signupCrypto';
import { randomCode } from '#lib/utils/randomCode';
import { formatStudentName } from '#lib/utils/studentQr';
import { saveSheetPlan } from './gradebookData';
import { planRows, type SheetPlan } from './sheetPlan';
import { applyTeams, claimDiff, freeStudentIds, sanitizeHeader, sanitizeTeam, type SignupHeader, type SignupTeam } from './teamSignup';

/** One sheet use as the sign-up sees it. */
export interface SignupUse {
  courseId: string;
  courseTitle: string;
  /** The use's `rubricGroup`. */
  group: string;
  title: string;
  items: readonly GradeItemRecord[];
  /** Active members, class-list order. */
  members: readonly CourseMember[];
  /** Students with a grade on the use: never on the link, and claimed so a forged submit is refused (`gradedStudents`). */
  gradedIds: ReadonlySet<string>;
  key: CryptoKey | null;
}

export interface SignupSettings {
  minSize: number;
  maxSize: number;
  askTopic: boolean;
  question?: string;
  codesRequired: boolean;
  expiresAt: string;
}

/** The live link as the teacher's panel shows it. */
export interface SignupLinkState {
  url: string;
  settings: SignupSettings;
  /** Free students on the link right now. */
  free: number;
  codesLeft: number;
  expiresAt: string;
}

interface Opened {
  info: SignupLinkInfo;
  link: ShareLink;
  contentKey: Uint8Array;
  header: SignupHeader | null;
  scopeKey: string;
}

const planOf = (items: readonly GradeItemRecord[]): SheetPlan => ({ teams: items[0]?.teams ?? [], schedule: items[0]?.schedule ?? [] });
const idsOf = (use: SignupUse) => use.members.map((m) => m.student.id);

async function handles(linkId: string, use: SignupUse): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  for (const m of use.members) out.set(m.student.id, await signupHandle(linkId, m.student.id)); // NOSONAR: one HMAC at a time is fast enough
  return out;
}

async function opened(use: SignupUse): Promise<Opened | null> {
  const scopeKey = await sheetScopeKey(use.group);
  const info = await getSignupLink(use.courseId, scopeKey);
  if (!info) return null;
  const { link, contentKey } = await unwrapShareKey(info.id, info.wrappedKey);
  const header = sanitizeHeader(await openSignup(info.id, contentKey, 'header', info.header).catch(() => null));
  return { info, link, contentKey, header, scopeKey };
}

function settingsOf(o: Opened): SignupSettings {
  return { minSize: o.info.minSize, maxSize: o.info.maxSize, askTopic: o.header?.askTopic ?? false, question: o.header?.question, codesRequired: o.info.codesRequired, expiresAt: o.info.expiresAt };
}

function headerFor(use: SignupUse, plan: SheetPlan, handleOf: Map<string, string>, settings: SignupSettings): SignupHeader {
  const byId = new Map(use.members.map((m) => [m.student.id, m.student]));
  const students = freeStudentIds(plan, idsOf(use), use.gradedIds).map((id) => ({ h: handleOf.get(id) ?? '', name: formatStudentName(byId.get(id)?.studentName) || '?' }));
  return { v: 1, title: use.title, courseTitle: use.courseTitle, students, minSize: settings.minSize, maxSize: settings.maxSize, askTopic: settings.askTopic, question: settings.question || undefined };
}

async function writeLink(use: SignupUse, scopeKey: string, link: ShareLink, contentKey: Uint8Array, header: SignupHeader, settings: SignupSettings): Promise<SignupLinkInfo> {
  return putSignupLink(use.courseId, scopeKey, {
    id: link.shareId,
    lookupHash: await lookupHash(await lookupSecret(link)),
    wrappedKey: await wrapShareKey(link, contentKey),
    header: await sealSignup(link.shareId, contentKey, 'header', header),
    minSize: settings.minSize,
    maxSize: settings.maxSize,
    codesRequired: settings.codesRequired,
    expiresAt: settings.expiresAt,
  });
}

const freeSet = (use: SignupUse) => new Set(freeStudentIds(planOf(use.items), idsOf(use), use.gradedIds));

const stateOf = (use: SignupUse, o: Opened, settings: SignupSettings, info = o.info): SignupLinkState => ({ url: signupUrl(location.origin, o.link), settings, free: freeSet(use).size, codesLeft: info.codesLeft, expiresAt: info.expiresAt });

/** Grouped students are claimed, the rest are free; the header is rewritten only when it changed. */
async function publish(use: SignupUse, o: Opened, settings: SignupSettings): Promise<SignupLinkState> {
  const plan = planOf(use.items);
  const handleOf = await handles(o.link.shareId, use);
  const free = freeSet(use);
  const grouped = idsOf(use).filter((id) => !free.has(id)).map((id) => handleOf.get(id) ?? '');
  const diff = claimDiff(o.info.claims, grouped);
  if (diff.add.length || diff.remove.length) await changeSignupClaims(use.courseId, o.scopeKey, diff);
  const header = headerFor(use, plan, handleOf, settings);
  const same = JSON.stringify(header) === JSON.stringify(o.header) && settings.expiresAt === o.info.expiresAt && settings.codesRequired === o.info.codesRequired;
  const info = same ? o.info : await writeLink(use, o.scopeKey, o.link, o.contentKey, header, settings);
  return stateOf(use, o, settings, info);
}

export interface SignupSync {
  /** The items as stored now; changed only when teams were added. */
  items: GradeItemRecord[];
  /** The new groups for the notice: "Group 3 (Ada Lovelace, Alan Turing)"; no approval, so the teacher is told who came in. */
  added: string[];
  skipped: number;
  /** Members left out because they got a grade meanwhile. */
  graded: number;
  /** Undefined with `error`: the link lives, its state is unknown. */
  state: SignupLinkState | undefined;
  /** The link could not be updated after the teams were stored; the caller takes the items first, then reports this. */
  error?: unknown;
}

/** What a sync changed, for the teacher; empty when nothing. */
export function syncNotice(s: SignupSync | null): string {
  if (!s) return '';
  const parts = [
    s.added.length ? translate('gradebook.signup.added', { count: s.added.length, teams: s.added.join('; ') }) : '',
    s.skipped ? translate('gradebook.signup.skipped', { count: s.skipped }) : '',
    s.graded ? translate('gradebook.signup.leftGraded', { count: s.graded }) : '',
  ];
  return parts.filter(Boolean).join(' ');
}

let chain: Promise<unknown> = Promise.resolve();
/** One sync at a time: a plan save and an open must never interleave their claim diffs. */
function serial<T>(job: () => Promise<T>): Promise<T> {
  const next = chain.then(job, job);
  chain = next.catch(() => undefined);
  return next;
}

/** Adds waiting teams to the plan (and deletes them on the server), then publishes claims and free students; null when the use has no live link. */
export function syncSignup(use: SignupUse): Promise<SignupSync | null> {
  return serial(async () => {
    const o = await opened(use);
    if (!o) return null;
    const handleOf = await handles(o.link.shareId, use);
    const studentOf = new Map([...handleOf].map(([id, h]) => [h, id]));
    const teams: SignupTeam[] = [];
    // Only submissions read here are deleted: one this tab cannot open stays for a later sync instead of being lost.
    const read: string[] = [];
    for (const sub of o.info.submissions) {
      const team = sanitizeTeam(await openSignup(o.info.id, o.contentKey, sub.id, sub.sealed).catch(() => null)); // NOSONAR: in order
      if (!team) continue;
      teams.push(team);
      read.push(sub.id);
    }
    let items = [...use.items];
    const applied = applyTeams(planOf(items), idsOf(use), teams, studentOf, (n) => translate('gradebook.teams.name', { n }), use.gradedIds);
    if (applied.added.length) {
      const normal = { teams: applied.plan.teams, schedule: planRows(applied.plan, idsOf(use)).map((r) => r.slot) };
      items = await saveSheetPlan(items, normal, use.key);
    }
    let state: SignupLinkState | undefined;
    let error: unknown;
    const now = { ...use, items };
    try {
      // Only after the plan is stored: a failed save leaves the teams waiting for the next open.
      for (const id of read) await deleteSignupSubmission(use.courseId, o.scopeKey, id); // NOSONAR: in order
      state = await publish(now, o, settingsOf(o));
    } catch (err) {
      // The added teams are stored: the caller must get them, or its next save would write the plan without them. A link that takes no more teams can still be closed.
      if (err instanceof ApiError && err.code === 'ERR_FEATURE_NOT_ALLOWED') state = stateOf(now, o, settingsOf(o));
      else error = err;
    }
    const nameById = new Map(use.members.map((m) => [m.student.id, formatStudentName(m.student.studentName) || '?']));
    const added = applied.added.map((team) => `${team.name} (${team.memberIds.map((id) => nameById.get(id) ?? '?').join(', ')})`);
    return { items, added, skipped: applied.skipped, graded: applied.graded, state, error };
  });
}

/** Opens a new link (closing an older one) and marks the students already in groups as taken. */
export function openSignupLink(use: SignupUse, settings: SignupSettings): Promise<SignupLinkState> {
  return serial(async () => {
    const scopeKey = await sheetScopeKey(use.group);
    const link = newShareLink();
    const contentKey = await signupContentKey(link);
    const plan = planOf(use.items);
    const handleOf = await handles(link.shareId, use);
    const header = headerFor(use, plan, handleOf, settings);
    const info = await writeLink(use, scopeKey, link, contentKey, header, settings);
    return publish(use, { info, link, contentKey, header, scopeKey }, settings);
  });
}

/** Changes size limits, questions, codes or deadline of the live link; the link stays. */
export function updateSignupLink(use: SignupUse, settings: SignupSettings): Promise<SignupLinkState | null> {
  return serial(async () => {
    const o = await opened(use);
    return o ? publish(use, o, settings) : null;
  });
}

/** *count* new one-time codes, for printing; the server keeps only their hashes. */
export function newSignupCodes(use: SignupUse, count: number): Promise<{ codes: string[]; codesLeft: number; url: string }> {
  return serial(async () => {
    const o = await opened(use);
    if (!o) throw new Error('No live sign-up link.');
    const codes = Array.from({ length: count }, () => randomCode(8));
    const hashes = await Promise.all(codes.map((c) => signupCodeHash(o.info.id, c)));
    const codesLeft = await addSignupCodes(use.courseId, o.scopeKey, hashes);
    return { codes, codesLeft, url: signupUrl(location.origin, o.link) };
  });
}

/** How many signed-up teams wait on the use's link and are not in the plan yet; closing the link deletes them. */
export async function waitingTeams(use: Pick<SignupUse, 'courseId' | 'group'>): Promise<number> {
  return (await getSignupLink(use.courseId, await sheetScopeKey(use.group)))?.submissions.length ?? 0;
}

/** Closes the use's link; one that is not there counts as closed. */
export function closeSignup(use: Pick<SignupUse, 'courseId' | 'group'>): Promise<void> {
  return serial(async () => closeSignupLink(use.courseId, await sheetScopeKey(use.group)));
}
