/** Sending filled criterion sheets to students like graded exams (issue #427, docs/dev/result_sharing.md): each student's sheet is drawn in the browser and goes through the same send run as exam results, under pseudonyms of the sheet use and the roster student. No objections, solution or class statistics. */

import { listResultDeliveries, listResultShares, revokeAllResultShares, type ShareOwner } from '#lib/api/resultShares';
import type { GradingState } from '#lib/analytics/examResults';
import type { CourseMember } from '#lib/courses/courseRoster';
import { rosterShareKey, sheetScopeKey } from '#lib/crypto/stickerKey';
import type { GradeEntryRecord, GradeItemRecord, GradingScheme } from '#lib/db/schema';
import type { ExamFileFields } from '#lib/export/fileName';
import { logExportAction } from '#lib/gdpr/exportAudit';
import { isUnconfirmedAgentEntry } from '#lib/gradebook/agentGrades';
import { filledSheets, renderFilledSheetPdf } from '#lib/gradebook/rubricPrint';
import { rubricProgress } from '#lib/gradebook/rubrics';
import { slotOf, type PlanRow } from '#lib/gradebook/sheetPlan';
import { translate } from '#lib/i18n';
import { formatDate } from '#lib/utils/format';
import { formatStudentName } from '#lib/utils/studentQr';
import type { Recipient } from './channels';
import { latestDeliveries, openRun, sessionKeys, type RunRecipient, type SendOptions, type ShareListing, type ShareOutcome, type ShareProgress } from './sendRun';

/** One use of a criterion sheet as the Send tab sees it. */
export interface SheetUseSource {
  courseId: string;
  courseTitle: string;
  /** The use's `rubricGroup`. */
  group: string;
  title: string;
  items: readonly GradeItemRecord[];
  /** The course's active members. */
  members: readonly CourseMember[];
  rows: readonly PlanRow[];
  scheme: GradingScheme;
  entryOf: (itemId: string, studentId: string) => GradeEntryRecord | undefined;
}

export interface SheetShareListing extends ShareListing {
  owner: ShareOwner;
  /** Students with an agent grade not confirmed yet: nothing is sent while any is open (GDPR Art. 22). */
  unconfirmedAgent: number;
}

export async function sheetOwner(courseId: string, group: string): Promise<ShareOwner> {
  return { kind: 'sheet', courseId, scopeKey: await sheetScopeKey(group) };
}

/** The roster student as the channels read it; the sticker minted for the roster carries the personal key. */
const recipientOf = (m: CourseMember): Recipient => ({ email: m.student.email, mebisId: m.student.mebisId, artemisId: m.student.artemisId, pseudonymRaw: m.student.stickerRaw });

const nameOf = (m: CourseMember) => formatStudentName(m.student.studentName ?? '') || '?';

const STATE: Record<string, GradingState> = { done: 'complete', partly: 'partial' };

/** How far the student's sheet is filled: an open agent grade counts as not filled, a typed result as done. */
function stateOf(source: SheetUseSource, studentId: string): GradingState {
  const progress = rubricProgress(source.items, (itemId) => {
    const entry = source.entryOf(itemId, studentId);
    if (isUnconfirmedAgentEntry(entry)) return undefined;
    return entry?.override ? null : entry?.criteria;
  });
  return STATE[progress ?? ''] ?? 'ungraded';
}

/** The use's students with grading state, live link and delivery status. */
export async function loadSheetShareListing(source: SheetUseSource): Promise<SheetShareListing> {
  await sessionKeys();
  const owner = await sheetOwner(source.courseId, source.group);
  const [shares, deliveries, keys] = await Promise.all([listResultShares(owner), listResultDeliveries(owner), Promise.all(source.members.map((m) => rosterShareKey(m.student.id)))]);
  const shareByKey = new Map(shares.map((s) => [s.studentKey, s]));
  const deliveryByKey = latestDeliveries(deliveries);
  const students = source.members.map((m, i) => {
    const state = stateOf(source, m.student.id);
    const graded = state !== 'ungraded' || source.items.some((item) => source.entryOf(item.id, m.student.id)?.value !== undefined);
    return { student: recipientOf(m), key: keys[i], name: nameOf(m), state, hasSubmission: graded, share: shareByKey.get(keys[i]), delivery: deliveryByKey.get(keys[i]) };
  });
  const known = new Set(keys);
  const unconfirmedAgent = source.members.filter((m) => source.items.some((item) => isUnconfirmedAgentEntry(source.entryOf(item.id, m.student.id)))).length;
  return { owner, students, orphans: shares.filter((s) => !known.has(s.studentKey)), deliveries, unconfirmedAgent };
}

/** File names as for the use's printed sheets: date of the first talk, course, sheet. */
const filesOf = (source: SheetUseSource): ExamFileFields => ({ datum: source.items[0]?.date ?? null, course: source.courseTitle, testart: source.title, title: source.title });

/** Sends the chosen students their filled sheet; one that cannot be drawn becomes a warning. */
export async function shareSheets(source: SheetUseSource, options: SendOptions, progress: ShareProgress): Promise<ShareOutcome> {
  const { key } = await sessionKeys();
  const owner = await sheetOwner(source.courseId, source.group);
  const keys = await Promise.all(source.members.map((m) => rosterShareKey(m.student.id)));
  const chosen = source.members.flatMap((m, i) => (options.studentKeys.has(keys[i]) ? [{ member: m, recipient: { student: recipientOf(m), key: keys[i], name: nameOf(m) } }] : []));
  // Throws while an agent grade among them is unconfirmed, before anything leaves the app.
  const sheets = filledSheets(
    source.items,
    chosen.map(({ member }) => {
      const slot = slotOf(source.rows, member.student.id)?.slot;
      return { id: member.student.id, name: member.student.studentName ?? '', date: slot?.date ? formatDate(slot.date) : undefined, topic: slot?.topic };
    }),
    source.entryOf,
    source.scheme
  );
  const run = await openRun(options, { owner, title: source.title || translate('gradebook.sheetUse.title'), files: filesOf(source), header: { kind: 'sheet' } }, chosen.map((c) => c.recipient));
  const reachable = new Set(run.reachable.map((r: RunRecipient) => r.key));
  await logExportAction(source.courseId, 'SHARE', key, 'Criterion sheet share');
  const todo = chosen.flatMap((c, i) => (reachable.has(c.recipient.key) ? [{ recipient: c.recipient, sheet: sheets[i] }] : []));
  let done = 0;
  progress(run.loopPhase, 0, todo.length);
  for (const { recipient, sheet } of todo) {
    try {
      await run.serve(recipient, await renderFilledSheetPdf(sheet)); // NOSONAR: one student after another, like the exam loop
    } catch (err) {
      run.warnings.push(`${recipient.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
    progress(run.loopPhase, ++done, todo.length);
  }
  return run.finish(progress);
}

/** Revokes the given links of the use, or all of them. */
/** A deleted sheet use: its links end with it (best effort; an unrevoked link still expires). */
export async function revokeSheetUse(item: GradeItemRecord): Promise<void> {
  try {
    await revokeAllResultShares(await sheetOwner(item.courseId, item.rubricGroup ?? item.id));
  } catch (err) {
    console.warn('Could not revoke the sheet links:', err);
  }
}
