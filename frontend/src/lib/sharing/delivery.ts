/** The delivery step of each share channel (issue #209): what happens with a student's link, or with the PDF itself (Artemis PDF mode, Mebis), once it is ready. Slips need nothing here; e-mail collects the links and sends them in batches at the end; Mebis collects the PDFs into a ZIP to download. */

import { announceResultMails, artemisErrorText, sendArtemisFile, sendArtemisMessage, sendResultMails, type ArtemisCourse, type ResultMail } from '#lib/api/integrations';
import { ApiError } from '#lib/api/client';
import { checkResultDeliveries, examOwner, type ResultDeliveryInfo, type ShareOwner } from '#lib/api/resultShares';
import type { ReplyMailFailure } from '#lib/db/schema';
import { mebisFeedbackPath } from '#lib/export/examExport';
import { ZipBuilder } from '#lib/export/zip';
import { examFileName, FILE_KIND, type ExamFileFields } from '#lib/export/fileName';
import { translate, translateIn } from '#lib/i18n';
import type { Locale } from '#lib/i18n/types';
import { formatDate } from '#lib/utils/format';
import { artemisIdOf, mebisIdOf } from '#lib/utils/studentQr';
import { sendsPdf, type ArtemisMode, type Recipient, type ShareChannelId } from './channels';
import { formatCode } from './shareCrypto';

export interface ArtemisTarget extends ArtemisCourse {
  mode: ArtemisMode;
}

export interface Delivery {
  /** True when the channel sends the graded PDF itself, so no link is made. */
  sendsPdf: boolean;
  /** Runs before any link of the run changes, with the students who have one: a run that stops early still leaves them as waiting. */
  prepare?(keys: readonly string[]): Promise<void>;
  /** *key* is the student's pseudonym, under which the server records the outcome; *code* is set only when the teacher chose to send the key or code along with the link; *expiresAt* is that student's link expiry (a kept link keeps its own, issue #310). */
  deliverLink(student: Recipient, key: string, name: string, url: string, code: string | null, expiresAt: Date): Promise<void>;
  deliverPdf(student: Recipient, key: string, name: string, filename: string, pdf: Uint8Array): Promise<void>;
  /** Sends what was collected, reporting how many are sent of how many; returns a warning per student it could not reach. */
  finish(progress?: (done: number, total: number) => void): Promise<string[]>;
  /** A file for the teacher to save once finished (the Mebis ZIP), if the channel makes one. */
  download?(): DeliveryFile | null;
}

export interface DeliveryFile {
  bytes: Uint8Array;
  type: string;
  fileName: string;
}

/** The server sends a request's mails before answering, so batches stay small enough for the request timeout (it takes up to 100). */
const MAIL_BATCH = 20;

const artemisUser = (student: Recipient): number => {
  const id = artemisIdOf(student);
  if (!id) throw new Error(translate('sharing.channels.artemis.missing'));
  return Number(id);
};

/** A token Artemis rejects fails every student alike, so the run stops at the first one instead of sealing and sending the rest. */
export const stopsRun = (err: unknown): boolean => err instanceof ApiError && err.code === 'ERR_ARTEMIS_AUTH';

/** A limit (per day or per hour) refuses every later group too, so the run stops at the first refusal and the next send continues there. */
const limitReached = (err: unknown): boolean => err instanceof ApiError && err.status === 429;

/** No usable answer (a timeout, a lost connection, a server error): the mail may have gone out all the same. */
const noAnswer = (err: unknown): boolean => err instanceof ApiError && err.code !== 'ERR_MAIL_UNAVAILABLE' && (err.status === 0 || err.status >= 500);

/** Why a reply mail counts as unsent; `quota` can be sent the next day, `unclear` may have arrived. */
export function mailFailureOf(err: unknown): ReplyMailFailure {
  if (noAnswer(err)) return 'unclear';
  return err instanceof ApiError && err.code === 'ERR_MAIL_QUOTA' ? 'quota' : 'error';
}

/** Per-student warnings carry Artemis's status and step, not only the generic message; a run-stopping error passes through unchanged. */
const withArtemisDetail = (sending: Promise<void>): Promise<void> =>
  sending.catch((err: unknown) => {
    if (stopsRun(err)) throw err;
    throw new Error(artemisErrorText(err));
  });

/** What a run delivers for: the share owner, the title students read (exam or criterion sheet), the fields file names are built from, and the message language. */
export interface DeliveryContext {
  owner: ShareOwner;
  title: string;
  files: ExamFileFields;
  artemis?: ArtemisTarget;
  language: Locale;
}

const mailNotSent = (name: string, reason: string) => `${translate('sharing.channels.email.failed', { name })} ${reason}`.trim();
const mailUnclear = (name: string) => translate('sharing.channels.email.unclear', { name });

interface QueuedMail {
  mail: ResultMail;
  name: string;
}

/** Sends one group and returns its warnings; throws when the request fails as a whole. */
async function sendMailBatch(context: DeliveryContext, batch: readonly QueuedMail[]): Promise<string[]> {
  const { failed, unlinked, unclear } = await sendResultMails(context.owner, context.title, context.language, batch.map((q) => q.mail));
  const nameAt = (index: number) => batch[index]?.name ?? '?';
  return [
    ...failed.map((index) => mailNotSent(nameAt(index), unlinked.includes(index) ? translate('sharing.delivery.reason.LINK') : '')),
    ...unclear.map((index) => mailUnclear(nameAt(index))),
  ];
}

/** The warning for each mail of a request that failed with *err*. */
function failedRequestWarnings(err: unknown, mails: readonly QueuedMail[]): string[] {
  const reason = err instanceof Error ? err.message : '';
  return mails.map((q) => (noAnswer(err) ? mailUnclear(q.name) : mailNotSent(q.name, reason)));
}

function mailDelivery(context: DeliveryContext): Delivery {
  const queued: QueuedMail[] = [];
  return {
    sendsPdf: false,
    prepare: (keys) => announceResultMails(context.owner, keys),
    deliverLink(student, key, name, url, code, expiresAt) {
      if (!student.email) return Promise.reject(new Error(translate('sharing.channels.email.missing')));
      queued.push({ mail: { email: student.email, studentKey: key, url, expiresAt, ...(code ? { code: formatCode(code) } : {}) }, name });
      return Promise.resolve();
    },
    deliverPdf: () => Promise.resolve(),
    async finish(progress) {
      if (queued.length === 0) return [];
      // Fails before any mail goes out: the run ends here with nobody mailed.
      await announceResultMails(context.owner, queued.map((q) => q.mail.studentKey));
      const warnings: string[] = [];
      progress?.(0, queued.length);
      for (let i = 0; i < queued.length; i += MAIL_BATCH) {
        const batch = queued.slice(i, i + MAIL_BATCH);
        try {
          warnings.push(...(await sendMailBatch(context, batch))); // NOSONAR: batches go one after another, so the mail server and the rate limit see a steady flow
        } catch (err) {
          if (limitReached(err)) {
            warnings.push(...failedRequestWarnings(err, queued.slice(i)));
            break;
          }
          warnings.push(...failedRequestWarnings(err, batch));
        }
        progress?.(Math.min(i + MAIL_BATCH, queued.length), queued.length);
      }
      return warnings;
    },
  };
}

/** Builds student messages synchronously in `context.language`: the caller loads that catalog first (`loadLocale`). */
export function createDelivery(channel: ShareChannelId, context: DeliveryContext): Delivery {
  const none = () => Promise.resolve();
  if (channel === 'email') return mailDelivery(context);
  if (channel === 'mebis') {
    const zip = new ZipBuilder();
    let count = 0;
    return {
      sendsPdf: true,
      deliverLink: none,
      deliverPdf(student, _key, name, _filename, pdf) {
        const id = mebisIdOf(student);
        if (!id) return Promise.reject(new Error(translate('sharing.channels.mebis.missing')));
        zip.add(mebisFeedbackPath(context.files, name, id), pdf);
        count++;
        return Promise.resolve();
      },
      finish: () => Promise.resolve([]),
      download: () => (count ? { bytes: zip.toBytes(), type: 'application/zip', fileName: examFileName(context.files, [FILE_KIND.mebis], 'zip') } : null),
    };
  }
  if (channel === 'artemis') {
    const target = context.artemis;
    if (!target) throw new Error(translate('sharing.channels.artemis.setupMissing'));
    // Messages to students use the language the teacher chose for them, not the UI's.
    const say = (key: Parameters<typeof translate>[0], vars?: Parameters<typeof translate>[1]) => translateIn(context.language, key, vars);
    const sheet = context.owner.kind === 'sheet';
    return {
      sendsPdf: sendsPdf(channel, target.mode),
      deliverLink: (student, key, _name, url, code, expiresAt) =>
        withArtemisDetail(
          sendArtemisMessage(
            target,
            artemisUser(student),
            `${say(sheet ? 'sharing.channels.artemis.sheetMessage' : 'sharing.channels.artemis.message', { exam: context.title, date: formatDate(expiresAt, context.language) })}\n\n${url}\n\n${code ? say('sharing.channels.artemis.withKey', { key: formatCode(code) }) : say('sharing.channels.artemis.needsKey')}`,
            { owner: context.owner, studentKey: key }
          )
        ),
      deliverPdf: (student, key, _name, filename, pdf) =>
        withArtemisDetail(
          sendArtemisFile(target, artemisUser(student), filename, pdf, say(sheet ? 'sharing.channels.artemis.sheetPdfMessage' : 'sharing.channels.artemis.pdfMessage', { exam: context.title }), {
            owner: context.owner,
            studentKey: key,
          })
        ),
      finish: () => Promise.resolve([]),
    };
  }
  return { sendsPdf: false, deliverLink: none, deliverPdf: none, finish: () => Promise.resolve([]) };
}

/** Tells one student their objection was answered, with the result link, through the same mail path as the results (issue #226); null once the mail server took it. */
export async function mailReviewReply(context: { examId: string; examTitle: string; expiresAt: Date; language: Locale }, student: Recipient, key: string, url: string): Promise<ReplyMailFailure | null> {
  if (!student.email) return 'error';
  const { failed, unclear } = await sendResultMails(examOwner(context.examId), context.examTitle, context.language, [{ email: student.email, studentKey: key, url, expiresAt: context.expiresAt }], 'review_reply');
  if (unclear.length) return 'unclear';
  return failed.length ? 'error' : null;
}

/** How often the dialog has the server read the bounce mailbox while it waits after an e-mail run (issue #221). */
export const BOUNCE_POLL_MS = 5000;

/** The bounce window ends at the latest `watchUntil` the server set (30 s after sending); a mail that never went out opens none. Null when nothing is watched. */
export function bounceWindowEnd(deliveries: readonly ResultDeliveryInfo[]): number | null {
  const ends = deliveries.filter((d) => d.channel === 'email' && d.status !== 'failed' && d.status !== 'waiting').map((d) => Date.parse(d.watchUntil));
  const end = Math.max(...ends);
  return ends.length && end > Date.now() ? end : null;
}

/** Reads the bounce mailbox every BOUNCE_POLL_MS until the window ends or *signal* aborts, reporting statuses and seconds left. A failed check is skipped: the next one, or the teacher's forwarded mail, catches up. */
export async function watchBounces(
  owner: ShareOwner,
  initial: readonly ResultDeliveryInfo[],
  onUpdate: (deliveries: ResultDeliveryInfo[], secondsLeft: number) => void,
  signal: AbortSignal
): Promise<void> {
  let end = bounceWindowEnd(initial);
  while (end !== null && !signal.aborted) {
    const left = end - Date.now();
    if (left <= 0) break;
    await new Promise<void>((resolve) => {
      // The listener goes with each wait, so polls do not pile up listeners on the signal.
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', done);
        resolve();
      };
      const timer = setTimeout(done, Math.min(BOUNCE_POLL_MS, left));
      signal.addEventListener('abort', done, { once: true });
    });
    if (signal.aborted) break;
    try {
      const deliveries = await checkResultDeliveries(owner); // NOSONAR: one check after another, never in parallel
      end = bounceWindowEnd(deliveries) ?? end;
      onUpdate(deliveries, Math.max(0, Math.ceil((end - Date.now()) / 1000)));
    } catch {
      // Skipped on purpose (see above).
    }
  }
}
