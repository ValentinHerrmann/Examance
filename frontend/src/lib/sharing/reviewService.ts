/** Teacher side of grading reviews (issue #226, docs/dev/grading_review.md): read objections, mark them opened, answer them. Objections are opened with the content key unwrapped from the share, so only this account can read them; the grade page stays pseudonymous. */

import { errorText } from '#lib/utils/errorText';
import { get } from 'svelte/store';
import { examOwner, listExamReviews, listResultShares, openShareReview, replyToShareReview, type ExamReviewInfo, type ResultShareInfo } from '#lib/api/resultShares';
import { joinKey, joinKeys } from '#lib/crypto/pseudonymKey';
import type { GradingReviewItem, GradingReviewRecord, ReplyMailFailure, StudentRecord, SubmissionRecord } from '#lib/db/schema';
import { reviewStore, type ReviewThread } from '#lib/grading/reviewStore';
import { loadExamCompileContext } from '#lib/grading/omrTemplatePrep';
import { exercisesOfVersion, mcGroupsOfVersion, versionsOf } from '#lib/exam/versions';
import { awaitSessionReady, sessionStore } from '#lib/stores/session';
import { reviewRepository } from '#lib/repositories/reviewRepository';
import { scoreRepository } from '#lib/repositories/scoreRepository';
import { studentRepository } from '#lib/repositories/studentRepository';
import type { Locale } from '#lib/i18n/types';
import { translate } from '#lib/i18n';
import { printableItems } from '#lib/export/reviewPrint';
import { channelCarries } from './channels';
import { mailFailureOf, mailReviewReply } from './delivery';
import { buildReviewItems } from './reviewItems';
import { saveReviewRecord } from './reviewRecord';
import { openReviewPart, sanitizeObjection, sanitizeReply, sealReviewPart, shareUrl, unwrapShareKey, type ReviewItem } from './shareCrypto';
import { allAnswered, threadAnswerItems } from './reviewStatus';
import { republishShare, type Republished } from './shareService';
import { debounce } from '#lib/utils/debounce';

/** The reply mail's language when the link went out without a message (slips): German, as on the send form; never the UI language. */
const DEFAULT_MAIL_LANGUAGE: Locale = 'de';

interface ExamReviews {
  examId: string;
  shares: Map<string, ResultShareInfo>;
  threads: Map<string, ReviewThread>;
  /** `joinKey`s of students with an e-mail address. */
  mailable: Set<string>;
  /** The exam's item keys: the only keys an objection may carry. */
  itemKeys: ReadonlySet<string>;
}

/** One reply mail: what it says and to whom. */
interface ReplyMail {
  context: { examId: string; examTitle: string; expiresAt: Date; language: Locale };
  student: StudentRecord;
  studentKey: string;
  url: string;
}

let loaded: ExamReviews | null = null;
/** Bumped per `showReview`, so a slow load for an earlier submission cannot overwrite the current one. */
let showSeq = 0;
/** Submissions whose reply is still going out, so switching back to one keeps Send disabled instead of starting a second send. */
const sendingFor = new Set<string>();

export async function sessionKey(): Promise<CryptoKey> {
  await awaitSessionReady();
  const key = get(sessionStore).sessionKey;
  if (!key) throw new Error('The session is locked.');
  return key;
}

/** Opens one server thread with the share's unwrapped content key; never marks it opened. */
export async function openThread(share: ResultShareInfo, row: ExamReviewInfo, itemKeys: ReadonlySet<string>): Promise<ReviewThread> {
  const thread: ReviewThread = { shareId: share.id, studentKey: share.studentKey, objections: {}, replies: {}, unreadable: false, submittedAt: row.submittedAt, openedAt: row.openedAt, repliedAt: row.repliedAt };
  if (!share.wrappedKey) return { ...thread, unreadable: true };
  try {
    const { contentKey } = await unwrapShareKey(share.id, share.wrappedKey);
    if (row.objection) thread.objections = sanitizeObjection(await openReviewPart(share.id, contentKey, 'objection', row.objection.ciphertext, row.objection.iv), itemKeys).items;
    if (row.reply) {
      const reply = sanitizeReply(await openReviewPart(share.id, contentKey, 'reply', row.reply.ciphertext, row.reply.iv), itemKeys);
      thread.replies = Object.fromEntries(Object.entries(reply.items).map(([k, v]) => [k, v.text]));
      thread.replyPoints = Object.fromEntries(Object.entries(reply.items).map(([k, v]) => [k, { before: v.pointsBefore, after: v.pointsAfter }]));
      // The server's flag is what the nav badge counts; replies sent before it existed are judged by their content.
      thread.replyComplete = row.replyComplete ?? allAnswered(threadAnswerItems(thread.objections, thread.replies, thread.replyPoints));
    }
  } catch (err) {
    console.warn('A review could not be opened:', err);
    return { ...thread, unreadable: true };
  }
  return thread;
}


/** The exam's shares, server threads (still sealed), students and gradable items: what the grade page and the objections overview read. */
export async function loadReviewSources(examId: string, key: CryptoKey) {
  const [shares, rows, students, ctx] = await Promise.all([listResultShares(examOwner(examId)), listExamReviews(examId), studentRepository.getByExamId(examId, key), loadExamCompileContext(examId, key)]);
  if (!ctx) throw new Error(translate('exam.page.examNotFoundOrDeleted'));
  // Every version's items; an exercise linked in several versions keeps its first version's label.
  const seen = new Set<string>();
  const [allExercises, allGroups] = [ctx.allExercises ?? ctx.exercises, ctx.allMcGroups ?? ctx.mcGroups];
  const items = versionsOf(ctx.exam)
    .flatMap((v) => buildReviewItems(exercisesOfVersion(allExercises, ctx.exam, v.id), mcGroupsOfVersion(allGroups, ctx.exam, v.id), []))
    .filter((item) => !seen.has(item.key) && seen.add(item.key));
  return { shares, rows, students, items, itemKeys: new Set(items.map((item) => item.key)) as ReadonlySet<string> };
}

/** Reads every share, objection and e-mail availability of the exam once for the grade page. */
export async function initReviews(examId: string): Promise<void> {
  loaded = null;
  try {
    const { shares, rows, students, itemKeys } = await loadReviewSources(examId, await sessionKey());
    const byId = new Map(shares.map((share) => [share.id, share]));
    const threads = new Map<string, ReviewThread>();
    for (const row of rows) {
      const share = byId.get(row.shareId);
      if (share) threads.set(row.studentKey, await openThread(share, row, itemKeys)); // NOSONAR: a handful of objections, opened one after another
    }
    const keys = await joinKeys(students);
    loaded = { examId, shares: byId, threads, mailable: new Set(keys.filter((_, i) => students[i].email)), itemKeys };
  } catch (err) {
    reviewStore.patch({ error: errorText(err) });
  }
}

/** Forgets the exam's reviews (leaving the grade page); held reply texts are stored first. */
export function resetReviews(): void {
  void flushDrafts();
  loaded = null;
  showSeq++;
  reviewStore.reset();
}

/** An unopened objection is read fresh and marked opened, which locks it for the student: the text the teacher sees is the one that got locked. A failed call keeps the thread unlocked and reports why. */
async function lockObjection(examId: string, exam: ExamReviews, thread: ReviewThread): Promise<{ thread: ReviewThread; error: string }> {
  const share = exam.shares.get(thread.shareId);
  if (!share || !thread.submittedAt || thread.openedAt) return { thread, error: '' };
  let current = thread;
  try {
    const fresh = (await listExamReviews(examId)).find((r) => r.shareId === thread.shareId);
    if (fresh) current = await openThread(share, fresh, exam.itemKeys);
    if (current.unreadable || !current.submittedAt) return { thread: current, error: '' };
    await openShareReview(examId, thread.shareId);
  } catch (err) {
    return { thread: current, error: errorText(err) };
  }
  const locked = { ...current, openedAt: new Date().toISOString() };
  exam.threads.set(thread.studentKey, locked);
  return { thread: locked, error: '' };
}

/** The objection kept in the submission's record when its link was replaced: answerable, but there is no server thread. */
function recordThread(record: GradingReviewRecord | null, studentKey: string): ReviewThread | null {
  const items = printableItems(record?.items ?? []);
  if (!record || items.length === 0) return null;
  const objections = Object.fromEntries(items.map((i) => [i.key, i.objection]));
  const replies = Object.fromEntries(items.filter((i) => i.reply).map((i) => [i.key, i.reply]));
  return { shareId: '', studentKey, objections, replies, unreadable: false, submittedAt: record.submittedAt, openedAt: record.submittedAt, repliedAt: record.repliedAt, replyComplete: allAnswered(items), fromRecord: true };
}

/** The kept record behind a server thread (held reply texts, an unsent reply mail); one that cannot be read only loses them, it never blocks the reply. */
async function keptRecord(examId: string, submissionId: string): Promise<GradingReviewRecord | null> {
  try {
    return await reviewRepository.getBySubmission(examId, submissionId, await sessionKey());
  } catch (err) {
    console.warn('The kept review record could not be read:', err);
    return null;
  }
}

/** Puts the submission's thread into the store, locking an unopened objection first; reply texts held in the record (issue #236) come back as drafts, and an unsent reply mail is offered again. */
export async function showReview(examId: string, sub: SubmissionRecord): Promise<void> {
  const seq = ++showSeq;
  const exam = loaded;
  // A failed load keeps its message in the store.
  if (exam?.examId !== examId) return;
  void flushDrafts();
  reviewStore.reset();
  const studentKey = await joinKey(sub);
  let thread = exam.threads.get(studentKey) ?? null;
  let record: GradingReviewRecord | null = null;
  let error = '';
  try {
    if (thread) {
      record = await keptRecord(examId, sub.id);
      ({ thread, error } = await lockObjection(examId, exam, thread));
    } else {
      record = await reviewRepository.getBySubmission(examId, sub.id, await sessionKey());
      thread = recordThread(record, studentKey);
    }
  } catch (err) {
    error = errorText(err);
  }
  if (seq !== showSeq || !thread) {
    if (seq === showSeq && error) reviewStore.patch({ error });
    return;
  }
  const lockFailed = Boolean(error) && !thread.openedAt;
  const mail = replyMailState(exam, thread);
  // An unsent mail belongs to an answer: a newer, unanswered objection offers none.
  const mailFailed = (mail.canMail && thread.repliedAt && record?.mailFailed) || null;
  reviewStore.set({ submissionId: sub.id, thread, ...mail, drafts: { ...thread.replies, ...record?.drafts }, notify: true, sending: sendingFor.has(sub.id), error, sentAt: null, mailFailed, lockFailed, dialog: null });
}

/** Reply texts per item key, trimmed. */
const trimmed = (drafts: Record<string, string>) => Object.fromEntries(Object.entries(drafts).map(([k, v]) => [k, v.trim()]));

/** Held reply texts are stored this long after the last keystroke. */
const DRAFT_SAVE_MS = 1500;
let pendingDrafts: { examId: string; submissionId: string; drafts: Record<string, string> } | null = null;
const saveDraftsSoon = debounce(() => void flushDrafts(), DRAFT_SAVE_MS);
/** The draft save in flight: a reply waits for it, so the reply's record write lands last. */
let draftWrite: Promise<void> = Promise.resolve();

/** A reply text typed for an objected item: shown at once, and held in the submission's sealed record until the reply is sent (issue #236), so an exercise pass can answer one exercise now and the others later. */
export function holdDraft(itemKey: string, text: string): void {
  reviewStore.setDraft(itemKey, text);
  const { submissionId, drafts } = get(reviewStore);
  if (!loaded || !submissionId) return;
  pendingDrafts = { examId: loaded.examId, submissionId, drafts };
  saveDraftsSoon();
}

/** Stores the held texts now (a student switch, the end of the page); a record that does not exist yet holds only drafts, never items, so the first-recorded points stay those of the reply. */
export function flushDrafts(): Promise<void> {
  saveDraftsSoon.cancel();
  const pending = pendingDrafts;
  pendingDrafts = null;
  if (!pending) return draftWrite;
  draftWrite = draftWrite.then(() => writeDrafts(pending));
  return draftWrite;
}

async function writeDrafts(pending: { examId: string; submissionId: string; drafts: Record<string, string> }): Promise<void> {
  try {
    const key = await sessionKey();
    const existing = await reviewRepository.getBySubmission(pending.examId, pending.submissionId, key);
    const record: GradingReviewRecord = existing ?? { id: crypto.randomUUID(), submissionId: pending.submissionId, items: [], submittedAt: null, repliedAt: null };
    await reviewRepository.save(pending.examId, { ...record, drafts: trimmed(pending.drafts) }, key);
  } catch (err) {
    if (get(reviewStore).submissionId === pending.submissionId) reviewStore.patch({ error: errorText(err) });
  }
}

/** A sent reply replaces the record without drafts: a held save still waiting must not bring them back. */
function dropPendingDrafts(submissionId: string): void {
  if (pendingDrafts?.submissionId !== submissionId) return;
  saveDraftsSoon.cancel();
  pendingDrafts = null;
}

/** The record's items for the thread: objections and replies, with the points as published before and after (null when nothing was republished). */
function recordItems(thread: ReviewThread, texts: Record<string, string>, change: { before: ReviewItem[]; after: ReviewItem[] } | null): GradingReviewItem[] {
  const find = (list: ReviewItem[] | undefined, k: string) => list?.find((i) => i.key === k);
  const keys = Object.keys({ ...thread.objections, ...texts }).filter((k) => thread.objections[k]?.trim() || texts[k]);
  return keys.map((k) => ({
    key: k,
    label: (find(change?.after, k) ?? find(change?.before, k))?.label ?? k,
    objection: thread.objections[k] ?? '',
    reply: texts[k] ?? '',
    pointsBefore: find(change?.before, k)?.points ?? null,
    pointsAfter: find(change?.after, k)?.points ?? null,
  }));
}

/** What the student reads per item: the reply text and the points change, with the "before" from the record so a repeated reply still shows the original points; every objected item is included, so a points-only answer counts (issue #280). */
function replyPayload(thread: ReviewThread, texts: Record<string, string>, saved: GradingReviewRecord, after: ReviewItem[]) {
  const items = Object.keys({ ...thread.objections, ...texts })
    .filter((k) => texts[k] || thread.objections[k]?.trim())
    .map((k) => [k, { text: texts[k] ?? '', pointsBefore: saved.items.find((i) => i.key === k)?.pointsBefore ?? null, pointsAfter: after.find((i) => i.key === k)?.points ?? null }] as const);
  return { items: Object.fromEntries(items) };
}

/** The share a reply republishes: the thread's own, or for a kept objection the student's newest link, if any. */
function shareForReply(exam: ExamReviews, thread: ReviewThread): ResultShareInfo | undefined {
  if (!thread.fromRecord) return exam.shares.get(thread.shareId);
  return [...exam.shares.values()].filter((share) => share.studentKey === thread.studentKey && share.updatable).at(-1);
}

/** Whether the reply can be mailed: only with an address and a link the e-mail channel may carry (never factor `none`, issue #291); `mailBlocked` names the case the dialog explains. */
function replyMailState(exam: ExamReviews, thread: ReviewThread): { canMail: boolean; mailBlocked: boolean } {
  const share = shareForReply(exam, thread);
  const linked = exam.mailable.has(thread.studentKey) && share !== undefined;
  const carries = share !== undefined && channelCarries('email', share.factor);
  return { canMail: linked && carries, mailBlocked: linked && !carries };
}

/** Sends the reply mail; null once the mail server took it. */
async function mailReply(mail: ReplyMail): Promise<ReplyMailFailure | null> {
  try {
    return await mailReviewReply(mail.context, mail.student, mail.studentKey, mail.url);
  } catch (err) {
    console.warn('The reply mail could not be sent:', err);
    return mailFailureOf(err);
  }
}

/** Keeps in the submission's record whether the reply's mail is unsent, so it can be sent again after a reload; never throws. */
function keepMailState(examId: string, submissionId: string, mailFailed: ReplyMailFailure | null): Promise<void> {
  draftWrite = draftWrite.then(async () => {
    try {
      const key = await sessionKey();
      const record = await reviewRepository.getBySubmission(examId, submissionId, key);
      if (record) await reviewRepository.save(examId, { ...record, mailFailed: mailFailed ?? undefined }, key);
    } catch (err) {
      console.warn('The state of the reply mail could not be kept:', err);
    }
  });
  return draftWrite;
}

function replyMailOf(examId: string, share: ResultShareInfo, published: Pick<Republished, 'link' | 'student' | 'examTitle'>): ReplyMail {
  return { context: { examId, examTitle: published.examTitle, expiresAt: new Date(share.expiresAt), language: share.language ?? DEFAULT_MAIL_LANGUAGE }, student: published.student, studentKey: share.studentKey, url: shareUrl(location.origin, published.link) };
}

/** The mail for a reply published earlier, built from the student's current link and address. */
async function storedReplyMail(exam: ExamReviews, thread: ReviewThread): Promise<ReplyMail> {
  const share = shareForReply(exam, thread);
  if (!share?.wrappedKey) throw new Error(translate('review.errors.notUpdatable'));
  const key = await sessionKey();
  const [{ link }, students, ctx] = await Promise.all([unwrapShareKey(share.id, share.wrappedKey), studentRepository.getByExamId(exam.examId, key), loadExamCompileContext(exam.examId, key)]);
  const student = students[(await joinKeys(students)).indexOf(thread.studentKey)];
  if (!ctx || !student) throw new Error(translate('review.errors.noSubmission'));
  return replyMailOf(exam.examId, share, { link, student, examTitle: ctx.exam.title ?? '' });
}

/** The submission's gradable items (of its version) with their current points. */
async function currentItems(examId: string, sub: SubmissionRecord, key: CryptoKey): Promise<ReviewItem[]> {
  const [ctx, scores] = await Promise.all([loadExamCompileContext(examId, key, sub.versionId), scoreRepository.getBySubmissionId(examId, sub.id, key)]);
  return ctx ? buildReviewItems(ctx.exercises, ctx.mcGroups, scores) : [];
}

/** Whether a reply answers every objected item; a reply item carries its text and points as the student reads them. */
function replyAnswersAll(thread: ReviewThread, items: Record<string, { text: string; pointsBefore: number | null; pointsAfter: number | null }>): boolean {
  const replies = Object.fromEntries(Object.entries(items).map(([k, v]) => [k, v.text]));
  const points = Object.fromEntries(Object.entries(items).map(([k, v]) => [k, { before: v.pointsBefore, after: v.pointsAfter }]));
  return allAnswered(threadAnswerItems(thread.objections, replies, points));
}

/** Stores the record, then republishes the share (which prints the record) and seals the reply for the student; the record's points are the first-recorded ones. `complete` says whether every objected item is answered (issue #280). */
async function publishReply(examId: string, sub: SubmissionRecord, thread: ReviewThread, share: ResultShareInfo | undefined, texts: Record<string, string>, repliedAt: string): Promise<{ published: Republished | null; complete: boolean }> {
  const key = await sessionKey();
  const kept: { record: GradingReviewRecord | null } = { record: null };
  const save = async (change: { before: ReviewItem[]; after: ReviewItem[] } | null) => {
    kept.record = await saveReviewRecord(examId, { id: crypto.randomUUID(), submissionId: sub.id, items: recordItems(thread, texts, change), submittedAt: thread.submittedAt, repliedAt }, key);
  };
  if (!share) {
    // No link to republish: the current scores still tell whether an item was answered by its points.
    await save({ before: [], after: await currentItems(examId, sub, key) });
    return { published: null, complete: allAnswered(kept.record?.items ?? []) };
  }
  const published = await republishShare(examId, share, { beforeRender: save });
  if (!kept.record) return { published, complete: true };
  const payload = replyPayload(thread, texts, kept.record, published.after);
  const complete = replyAnswersAll(thread, payload.items);
  // A kept objection has no server thread to answer.
  if (!thread.fromRecord) {
    await replyToShareReview(examId, share.id, await sealReviewPart(share.id, published.contentKey, 'reply', payload), complete);
  }
  return { published, complete };
}

/** Sends the reply: scores are saved by the caller (*flush*), then the record is stored, the graded PDF re-sealed under the same link, the reply stored and, if asked, mailed. Safe to repeat after a failure. For an objection kept from a replaced link only the record and the student's current link's PDF are updated. */
export async function sendReviewReply(examId: string, sub: SubmissionRecord, flush: () => Promise<void>): Promise<void> {
  const state = get(reviewStore);
  const thread = state.thread;
  const exam = loaded;
  if (!thread || !exam || state.submissionId !== sub.id || sendingFor.has(sub.id)) return;
  const share = shareForReply(exam, thread);
  if (!share && !thread.fromRecord) return;
  sendingFor.add(sub.id);
  dropPendingDrafts(sub.id);
  reviewStore.patch({ sending: true, error: '', sentAt: null, mailFailed: null });
  // The teacher may move to another student while this runs: the outcome lands only on this one's panel (issue #291).
  const stillShown = () => get(reviewStore).submissionId === sub.id;
  try {
    await flush();
    await draftWrite;
    const texts = trimmed(state.drafts);
    const repliedAt = new Date().toISOString();
    const { published, complete } = await publishReply(examId, sub, thread, share, texts, repliedAt);
    const wantsMail = state.notify && replyMailState(exam, thread).canMail;
    const mailFailed = published && share && wantsMail ? await mailReply(replyMailOf(examId, share, published)) : null;
    // The new record starts without an unsent mail, so only a failure is kept.
    if (mailFailed) await keepMailState(examId, sub.id, mailFailed);
    const sent: ReviewThread = { ...thread, replies: texts, repliedAt, replyComplete: complete };
    if (!thread.fromRecord) exam.threads.set(thread.studentKey, sent);
    if (stillShown()) reviewStore.patch({ thread: sent, sending: false, sentAt: repliedAt, mailFailed });
  } catch (err) {
    if (stillShown()) reviewStore.patch({ sending: false, error: errorText(err) });
  } finally {
    sendingFor.delete(sub.id);
  }
}

/** Sends the reply mail again after it failed, also after a reload; the reply itself is already stored and published. */
export async function resendReviewMail(): Promise<void> {
  const { thread, submissionId, mailFailed: before } = get(reviewStore);
  const exam = loaded;
  if (!exam || !thread || !submissionId || !before || sendingFor.has(submissionId)) return;
  sendingFor.add(submissionId);
  reviewStore.patch({ sending: true, error: '' });
  const stillShown = () => get(reviewStore).submissionId === submissionId;
  try {
    const mailFailed = await mailReply(await storedReplyMail(exam, thread));
    await keepMailState(exam.examId, submissionId, mailFailed);
    if (stillShown()) reviewStore.patch({ sending: false, mailFailed, sentAt: thread.repliedAt });
  } catch (err) {
    if (stillShown()) reviewStore.patch({ sending: false, error: errorText(err) });
  } finally {
    sendingFor.delete(submissionId);
  }
}

/** Whether any submission of the exam has an objection to print; null when it cannot be read, so the print options stay hidden rather than claiming there are none. */
export async function examHasReviews(examId: string): Promise<boolean | null> {
  try {
    const records = await reviewRepository.listByExam(examId, await sessionKey());
    return records.some((rec) => printableItems(rec.items).length > 0);
  } catch {
    return null;
  }
}

/** The printable objections of one submission, or none when they cannot be read (a download is never blocked by it). */
export async function printableReviewOf(examId: string, submissionId: string): Promise<GradingReviewItem[]> {
  try {
    const record = await reviewRepository.getBySubmission(examId, submissionId, await sessionKey());
    return printableItems(record?.items ?? []);
  } catch {
    return [];
  }
}
