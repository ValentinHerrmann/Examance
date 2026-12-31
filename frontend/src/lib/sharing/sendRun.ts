/** One send of personal results to students, whatever is sent (graded exams, issue #207; filled criterion sheets, issue #427): seals each student's PDF under their kept or a new link, delivers it through the chosen channel and prints the slips. The exam and sheet flows only render the PDFs (docs/dev/result_sharing.md). */

import { get } from 'svelte/store';
import type { GradingState } from '#lib/analytics/examResults';
import { createResultShare, listResultShares, type ExamReviewInfo, type ResealedReview, type DeliveryStatus, type ResultDeliveryInfo, type ResultShareInfo, type ShareOwner } from '#lib/api/resultShares';
import { ApiError } from '#lib/api/client';
import { personalKey } from '#lib/crypto/stickerKey';
import { examFileName, FILE_KIND, type ExamFileFields } from '#lib/export/fileName';
import { loadLocale, translate } from '#lib/i18n';
import type { Locale } from '#lib/i18n/types';
import { moduleBlocked } from '#lib/modules/modules';
import { awaitSessionReady, sessionStore } from '#lib/stores/session';
import { compareText } from '#lib/utils/listSort';
import { randomCode } from '#lib/utils/randomCode';
import { stickerRawOf } from '#lib/utils/studentQr';
import { incompatibleStudents, sendsMessage, SHARE_CHANNELS, type Recipient, type ShareChannelId } from './channels';
import { rememberResultLink, showResultLinks } from '#lib/demo/resultLinks';
import { createDelivery, type ArtemisTarget, type DeliveryFile } from './delivery';
import { DAY_MS } from './reviewItems';
import { lookupHash, lookupSecret, newShareLink, openReviewPart, sealReviewPart, sealShare, shareUrl, unwrapShareKey, wrapShareKey, type ReviewItem, type ShareDocuments, type ShareFactor, type ShareHeader, type ShareLink } from './shareCrypto';
import { renderShareSlips, type SlipEntry } from './slipsPdf';

/** One row of the send page's student list. */
export interface ShareStudent {
  /** The exam student, or a roster student mapped onto the fields channels read. */
  student: Recipient;
  /** The student's pseudonym: what a share and a delivery status are stored under. */
  key: string;
  name: string;
  state: GradingState;
  /** False when there is nothing to send (no scanned exam, an empty sheet): the row cannot be picked. */
  hasSubmission: boolean;
  /** The graded submission, for the link from an objection to the grading page (exams only). */
  submissionId?: string;
  share?: ResultShareInfo;
  /** The latest e-mail or Artemis delivery status (issue #221). */
  delivery?: ResultDeliveryInfo;
}

/** What the send page lists for an exam or a sheet use. */
export interface ShareListing {
  students: ShareStudent[];
  /** Live shares whose student is no longer listed. */
  orphans: ResultShareInfo[];
  /** Every delivery status, for the bounce window. */
  deliveries: ResultDeliveryInfo[];
}

/** What every send asks, whatever it sends. */
export interface SendOptions {
  channel: ShareChannelId;
  factor: ShareFactor;
  /** Days from now, or `keep`: a student's kept link keeps its expiry, a new link gets `DEFAULT_EXPIRY_DAYS` (issue #310). */
  expiryDays: number | 'keep';
  /** The teacher confirmed sending with protection `none` onto links that have a key or code (`downgrades`). */
  allowDowngrade?: boolean;
  /** `ShareStudent.key` of every student to send to. */
  studentKeys: ReadonlySet<string>;
  /** Course, token and mode for the Artemis channel; the token is only passed on. */
  artemis?: ArtemisTarget;
  /** Language of the message to students (e-mail, Artemis). */
  language: Locale;
  /** Send the key or code along with the link (teacher's opt-in; weaker than a separate factor). */
  includeCode: boolean;
  /** Objections accepted until then (exams only, issue #226); null or absent = off. Never after the link expires. */
  reviewUntil?: Date | null;
}

export interface ShareOutcome {
  shared: number;
  channel: ShareChannelId;
  warnings: string[];
  /** What the teacher saves: the slips or code slips PDF, or the Mebis ZIP. */
  download: DeliveryFile | null;
}

/** *phase* names what runs: compiling the solution, preparing (encrypt and upload) links, sending (Artemis per student, e-mail per batch) or packing the Mebis ZIP; *done* of *total* counts finished ones. */
export type SharePhase = 'solution' | 'preparing' | 'sending' | 'packing';
export type ShareProgress = (phase: SharePhase, done?: number, total?: number) => void;

export const SHARE_EXPIRY_DAYS = [7, 14, 30, 90] as const;
export const DEFAULT_EXPIRY_DAYS = 30;

export async function sessionKeys() {
  await awaitSessionReady();
  const { sessionKey: key, fallbackSessionKey } = get(sessionStore);
  if (!key) throw new Error(translate('dashboard.sessionState.lockedTitle'));
  return { key, fallbackSessionKey };
}

/** Whether a send keeps *share* as the student's link (issue #310): only a share made with a wrapped key can be sealed again. */
export function canKeep(share: ResultShareInfo | undefined): share is ResultShareInfo & { wrappedKey: Uint8Array } {
  return Boolean(share?.updatable && share.wrappedKey);
}

/** A send with protection `none` onto a kept link that has a key or code: anyone who got an earlier message (mail provider, Artemis) could then open it, so the teacher must confirm. */
export function downgrades(share: ResultShareInfo | undefined, factor: ShareFactor): boolean {
  return factor === 'none' && canKeep(share) && share.factor !== 'none';
}

/** The expiry dates of the chosen students' links that a send keeps, for the picker's "keep" option; null when none is kept. */
export function keptExpiryRange(students: readonly ShareStudent[]): { first: Date; last: Date } | null {
  const dates = students.flatMap((s) => (canKeep(s.share) ? [new Date(s.share.expiresAt).getTime()] : []));
  return dates.length ? { first: new Date(Math.min(...dates)), last: new Date(Math.max(...dates)) } : null;
}

/** Days every link of this send stays valid at least, for the objection deadline: the picked days, or with `keep` the shortest of each kept link's remaining days and `DEFAULT_EXPIRY_DAYS` for a new link. */
export function expiryLimitDays(expiry: string, students: readonly ShareStudent[], now = Date.now()): number {
  if (expiry !== 'keep') return Number(expiry) || 0;
  const days = students.map((s) => (canKeep(s.share) ? Math.max(0, Math.floor((new Date(s.share.expiresAt).getTime() - now) / DAY_MS)) : DEFAULT_EXPIRY_DAYS));
  return days.length ? Math.min(...days) : DEFAULT_EXPIRY_DAYS;
}

/** The second secret of a share: the student's personal key from their sticker or exam copy, for the code factor too, so code slips double as a reprint of a lost key; a fresh code only for students without a sticker. */
export async function shareCode(factor: ShareFactor, raw: string | null): Promise<string | null> {
  if (factor === 'none') return null;
  if (raw) return personalKey(raw);
  return factor === 'code' ? randomCode(8) : null;
}

/** The newest status per student across channels (the list is ordered by update time). */
export function latestDeliveries(deliveries: readonly ResultDeliveryInfo[]): Map<string, ResultDeliveryInfo> {
  return new Map(deliveries.map((d) => [d.studentKey, d]));
}

/** Who still needs a message, by the newest status: the one rule behind the preselection, the "not reached" count and the badge. `unclear` may have arrived, so only the teacher picks it. */
export function mailNeed(d: { status: DeliveryStatus } | undefined): 'needed' | 'unclear' | 'done' {
  switch (d?.status) {
    case 'sent':
    case 'delayed':
      return 'done';
    case 'unclear':
      return 'unclear';
    default:
      return 'needed';
  }
}

/** A message was meant for the student but did not reach them. */
export const undelivered = (d: ResultDeliveryInfo | undefined): boolean => d !== undefined && mailNeed(d) === 'needed';

/** Why an e-mail did not go out, as the server stores it (`services/result_deliveries.py`); any other `detail` is shown as it is. */
export const UNSENT_REASONS = ['SMTP', 'QUOTA', 'LINK'] as const;
export type UnsentReason = (typeof UNSENT_REASONS)[number];

export const unsentReason = (d: ResultDeliveryInfo | undefined): UnsentReason | null =>
  (d?.channel === 'email' && mailNeed(d) === 'needed' && UNSENT_REASONS.find((reason) => reason === d.detail)) || null;

/** Artemis sends inside the per-student loop, Mebis packs there; slips and e-mail prepare links (e-mail sends at the end). */
function loopPhaseFor(channel: ShareChannelId): SharePhase {
  if (channel === 'artemis') return 'sending';
  if (channel === 'mebis') return 'packing';
  return 'preparing';
}

/** A student's current link, kept for the new send (issue #310): its token and the content key the thread is sealed under. */
interface KeptLink {
  share: ResultShareInfo;
  link: ShareLink;
  oldKey: Uint8Array;
}

/** The student's own link when it can be kept; a share made before links could be updated has no wrapped key and gets a new link. */
async function keptLinkOf(old: ResultShareInfo | undefined): Promise<KeptLink | null> {
  if (!canKeep(old)) return null;
  const { link, contentKey } = await unwrapShareKey(old.id, old.wrappedKey).catch((err: unknown) => {
    throw new KeptLinkError(err);
  });
  return { share: old, link, oldKey: contentKey };
}

/** The kept link or its thread could not be opened: that student is skipped and their link stays as it was. */
class KeptLinkError extends Error {
  constructor(cause: unknown) {
    super('The kept link could not be opened.', { cause });
  }
}

/** The kept link's thread sealed again under its new content key, so the student still reads it after a factor or code change; with the state it was read in, so a thread changed meanwhile refuses the update. */
async function resealThread(kept: KeptLink, newKey: Uint8Array, row: ExamReviewInfo | undefined): Promise<ResealedReview> {
  const out: ResealedReview = { submittedAt: row?.submittedAt ?? null, repliedAt: row?.repliedAt ?? null };
  if (!row) return out;
  const id = kept.share.id;
  try {
    if (row.objection) out.objection = await sealReviewPart(id, newKey, 'objection', await openReviewPart(id, kept.oldKey, 'objection', row.objection.ciphertext, row.objection.iv));
    if (row.reply) out.reply = await sealReviewPart(id, newKey, 'reply', await openReviewPart(id, kept.oldKey, 'reply', row.reply.ciphertext, row.reply.iv));
  } catch (err) {
    throw new KeptLinkError(err);
  }
  return out;
}

/** A student's link expiry for this send: the kept link's own when the teacher keeps it, else counted from now. */
function linkExpiry(expiryDays: SendOptions['expiryDays'], kept: KeptLink | null): { expiresAt: Date; days: number; keepExpiry: boolean } {
  if (expiryDays === 'keep' && kept) return { expiresAt: new Date(kept.share.expiresAt), days: DEFAULT_EXPIRY_DAYS, keepExpiry: true };
  const days = expiryDays === 'keep' ? DEFAULT_EXPIRY_DAYS : expiryDays;
  return { expiresAt: new Date(Date.now() + days * DAY_MS), days, keepExpiry: false };
}

/** What one student's share is sealed from. */
export interface StudentShareInput {
  owner: ShareOwner;
  request: SendOptions;
  studentKey: string;
  old: ResultShareInfo | undefined;
  code: string | null;
  header: ShareHeader;
  /** The review items, built only when objections are on or a promised deadline still runs. */
  items: () => ReviewItem[];
  docs: ShareDocuments;
  threads: ReadonlyMap<string, ExamReviewInfo>;
  name: string;
  warnings: string[];
}

/** Seals one student's result under their kept link (or a new one) and stores it; null, with a warning, when the kept link or its thread cannot be opened, the thread changed meanwhile, or the teacher did not confirm a downgrade to `none`, so that link is left alone. */
export async function storeStudentShare(input: StudentShareInput): Promise<{ link: ShareLink; expiresAt: Date } | null> {
  const { request, old, name, warnings } = input;
  if (downgrades(old, request.factor) && !request.allowDowngrade) {
    warnings.push(translate('sharing.errors.downgradeRefused', { name }));
    return null;
  }
  try {
    const kept = await keptLinkOf(old);
    const link = kept?.link ?? newShareLink();
    const { expiresAt, days, keepExpiry } = linkExpiry(request.expiryDays, kept);
    const reviewUntil = request.reviewUntil ? new Date(Math.min(request.reviewUntil.getTime(), expiresAt.getTime())) : null;
    // With the module blocked the server keeps the kept link's deadline (`keep_review`), so the student's form still needs its exercises.
    const promised = kept?.share.reviewUntil && moduleBlocked('objections');
    const header: ShareHeader = reviewUntil || promised ? { ...input.header, items: input.items() } : input.header;
    const sealed = await sealShare(link, request.factor, input.code, header, input.docs);
    const review = kept && input.owner.kind === 'exam' ? await resealThread(kept, sealed.contentKey, input.threads.get(kept.share.id)) : undefined;
    await createResultShare(input.owner, {
      id: link.shareId,
      studentKey: input.studentKey,
      lookupHash: await lookupHash(await lookupSecret(link)),
      factor: request.factor,
      expiryDays: days,
      sealed,
      wrappedKey: await wrapShareKey(link, sealed.contentKey),
      reviewUntil,
      keepExpiry,
      review,
      // The reply mail to an objection follows the language of the message that carried the link (issue #484).
      ...(sendsMessage(request.channel) ? { language: request.language } : {}),
    });
    return { link, expiresAt };
  } catch (err) {
    if (err instanceof ApiError && err.code === 'ERR_SHARE_REVIEW_CHANGED') {
      warnings.push(translate('sharing.errors.reviewChanged', { name }));
      return null;
    }
    if (!(err instanceof KeptLinkError)) throw err;
    console.warn('A kept link could not be opened:', err.cause);
    warnings.push(translate('sharing.errors.keepLinkFailed', { name }));
    return null;
  }
}

/** A student a run serves. */
export interface RunRecipient {
  student: Recipient;
  key: string;
  name: string;
}

/** What an exam adds to one student's share: class info, the solution and the objection thread. */
export interface ServeExtra {
  header?: Partial<ShareHeader>;
  solution?: Uint8Array;
  items?: () => ReviewItem[];
  threads?: ReadonlyMap<string, ExamReviewInfo>;
  /** Runs before the student's current link is sealed again; false skips the student and leaves the link alone. */
  beforeKeep?: (old: ResultShareInfo) => Promise<boolean>;
}

/** A send in progress: serve each reachable student's PDF, then finish. */
export interface ShareRun {
  sendsPdf: boolean;
  /** The chosen students this channel and factor can serve; the others are already warnings. */
  reachable: RunRecipient[];
  /** The students' current links by key; empty for a PDF channel, which makes none. */
  current: ReadonlyMap<string, ResultShareInfo>;
  warnings: string[];
  /** The phase of the per-student loop. */
  loopPhase: SharePhase;
  serve(recipient: RunRecipient, pdf: Uint8Array, extra?: ServeExtra): Promise<void>;
  /** Sends what was collected and prints the slips (or packs the ZIP). */
  finish(progress: ShareProgress): Promise<ShareOutcome>;
}

/** Starts a send to *chosen* for *owner*: *title* is what students read, *files* names the downloaded files. Throws when the channel cannot carry the factor. */
export async function openRun(options: SendOptions, context: { owner: ShareOwner; title: string; files: ExamFileFields; header?: Partial<ShareHeader> }, chosen: readonly RunRecipient[]): Promise<ShareRun> {
  const channel = SHARE_CHANNELS.find((c) => c.id === options.channel);
  await loadLocale(options.language);
  const delivery = createDelivery(options.channel, { owner: context.owner, title: context.title, files: context.files, artemis: options.artemis, language: options.language });
  // A channel that hands the link to a third party carries only factors with a second secret (docs/dev/result_sharing.md).
  if (!channel || (!delivery.sendsPdf && !channel.factors.includes(options.factor))) throw new Error(translate('sharing.errors.factorChannel'));

  const blocked = new Map(incompatibleStudents(delivery.sendsPdf ? null : options.factor, channel, chosen.map((c) => c.student)).map((b) => [b.student, b.reason]));
  const warnings = chosen.flatMap((c) => {
    const reason = blocked.get(c.student);
    return reason ? [`${c.name}: ${translate(reason)}`] : [];
  });
  const current = delivery.sendsPdf ? new Map<string, ResultShareInfo>() : new Map((await listResultShares(context.owner)).map((share) => [share.studentKey, share]));
  const linked = chosen.filter((c) => !blocked.has(c.student) && current.has(c.key)).map((c) => c.key);
  if (linked.length) await delivery.prepare?.(linked);
  const entries: SlipEntry[] = [];
  let sentPdfs = 0;

  return {
    sendsPdf: delivery.sendsPdf,
    reachable: chosen.filter((c) => !blocked.has(c.student)),
    current,
    warnings,
    loopPhase: loopPhaseFor(options.channel),
    async serve(r, pdf, extra = {}) {
      const filename = examFileName(context.files, [r.name], 'pdf');
      if (delivery.sendsPdf) {
        await delivery.deliverPdf(r.student, r.key, r.name, filename, pdf);
        sentPdfs++;
        return;
      }
      const old = current.get(r.key);
      if (old && extra.beforeKeep && !(await extra.beforeKeep(old))) return;
      const code = await shareCode(options.factor, stickerRawOf(r.student));
      const header: ShareHeader = { filename, examTitle: context.title, ...context.header, ...extra.header };
      const stored = await storeStudentShare({ owner: context.owner, request: options, studentKey: r.key, old, code, header, items: extra.items ?? (() => []), docs: { graded: pdf, solution: extra.solution }, threads: extra.threads ?? new Map(), name: r.name, warnings });
      if (!stored) return;
      const url = shareUrl(location.origin, stored.link);
      if (__IS_DEMO__) rememberResultLink({ name: r.name, url, code });
      await delivery.deliverLink(r.student, r.key, r.name, url, options.includeCode ? code : null, stored.expiresAt);
      entries.push({ name: r.name, url, expiresAt: stored.expiresAt, ...(options.factor === 'code' && code ? { code } : {}) });
    },
    async finish(progress) {
      const missed = await delivery.finish((done, total) => progress('sending', done, total));
      warnings.push(...missed);
      if (__IS_DEMO__) showResultLinks();
      entries.sort((a, b) => compareText(a.name, b.name));
      // Slips carry the links; on other channels only the codes, which must reach students apart from the link.
      const printed = options.channel === 'slips' || (options.factor === 'code' && !delivery.sendsPdf);
      const slips = printed && entries.length ? await renderShareSlips({ examTitle: context.title, factor: options.factor, entries, codesOnly: options.channel !== 'slips' }) : null;
      return {
        shared: entries.length + sentPdfs - missed.length,
        channel: options.channel,
        warnings,
        download: slips
          ? { bytes: slips, type: 'application/pdf', fileName: examFileName(context.files, [options.channel === 'slips' ? FILE_KIND.links : FILE_KIND.codes], 'pdf') }
          : (delivery.download?.() ?? null),
      };
    },
  };
}
