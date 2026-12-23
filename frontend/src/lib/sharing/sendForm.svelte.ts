/** The state of a send page (exam results, issue #212; criterion sheets, issue #427): the chosen students, channel, protection, expiry and message language, what they rule out, and the run's progress and bounce wait. Both send pages hold one; what only exams offer stays on the exam page. */

import { closeResultDeliveries, type ResultDeliveryInfo, type ShareOwner } from '#lib/api/resultShares';
import type { ArtemisCourse } from '#lib/api/integrations';
import { translate, type TranslationKey } from '#lib/i18n';
import type { Locale } from '#lib/i18n/types';
import type { FeatureName } from '#lib/stores/capabilities';
import { downloadBlob } from '#lib/utils/download';
import { channelUnavailable, incompatibleStudents, sendsMessage as channelSendsMessage, sendsPdf as channelSendsPdf, SHARE_CHANNELS, type ArtemisMode, type ShareChannelId } from './channels';
import { watchBounces } from './delivery';
import { DEFAULT_EXPIRY_DAYS, downgrades, keptExpiryRange, latestDeliveries, mailNeed, undelivered, unsentReason, type SendOptions, type ShareListing, type ShareOutcome, type SharePhase } from './sendRun';
import type { ShareFactor } from './shareCrypto';

export type RunProgress = { phase: SharePhase; done: number; total: number };

const DONE = { slips: 'sharing.share.done', email: 'sharing.channels.email.done', artemis: 'sharing.channels.artemis.done', mebis: 'sharing.channels.mebis.done' } as const;
/** The send button's label per channel. */
const RUN_LABELS: Record<ShareChannelId, TranslationKey> = { slips: 'sharing.share.run', email: 'sharing.share.runDelivery', artemis: 'sharing.share.runDelivery', mebis: 'sharing.channels.mebis.run' };

export class SendForm {
  selected = $state.raw<Set<string>>(new Set());
  channel = $state<ShareChannelId>('slips');
  factor = $state<ShareFactor>('none');
  /** Null: automatic ("keep" when a chosen student has a link that is kept, else the default); a teacher's pick wins (issue #310). */
  expiryChoice = $state<string | null>(null);
  /** Students are addressed in German unless the teacher picks otherwise; the UI language does not decide it. */
  language = $state<Locale>('de');
  includeCode = $state(false);
  artemisCourse = $state.raw<ArtemisCourse | null>(null);
  artemisMode = $state<ArtemisMode>('link');
  running = $state(false);
  /** Sending a class can take minutes: phase and count drive a filling bar and an "x of y" label. */
  progress = $state<RunProgress | null>(null);
  /** The listing is older than the last run, because loading it again failed: nothing can be sent until it loads. */
  stale = $state(false);
  outcome = $state.raw<ShareOutcome | null>(null);
  /** After an e-mail run the page waits for returned mails (issue #221); later ones are mailed to the teacher. */
  waiting = $state<{ secondsLeft: number } | null>(null);
  #waitAbort: AbortController | null = null;

  readonly #features: () => Partial<Record<FeatureName, boolean>>;
  readonly #listing: () => ShareListing | null;
  readonly #owner: () => ShareOwner;

  constructor(features: () => Partial<Record<FeatureName, boolean>>, listing: () => ShareListing | null, owner: () => ShareOwner) {
    this.#features = features;
    this.#listing = listing;
    this.#owner = owner;
  }

  /** Every channel is listed; one the account or server cannot use is greyed out with its reason. */
  unavailable = $derived.by(() => new Map(SHARE_CHANNELS.map((c) => [c.id, channelUnavailable(c, this.#features())])));
  currentChannel = $derived(SHARE_CHANNELS.find((c) => c.id === this.channel && !this.unavailable.get(c.id)) ?? SHARE_CHANNELS[0]);
  /** Artemis PDF mode and Mebis make no link, so no factor applies. */
  sendsPdf = $derived(channelSendsPdf(this.currentChannel.id, this.artemisMode));
  /** E-mail and Artemis write a message to each student; slips and the Mebis ZIP do not. */
  sendsMessage = $derived(channelSendsMessage(this.currentChannel.id));
  setupMissing = $derived(this.currentChannel.id === 'artemis' && !this.artemisCourse);
  chosen = $derived.by(() => this.#listing()?.students.filter((s) => this.selected.has(s.key)) ?? []);
  keptRange = $derived(keptExpiryRange(this.chosen));
  expiry = $derived.by(() => {
    const fallback = this.keptRange ? 'keep' : String(DEFAULT_EXPIRY_DAYS);
    if (this.expiryChoice === 'keep' && !this.keptRange) return String(DEFAULT_EXPIRY_DAYS);
    return this.expiryChoice ?? fallback;
  });
  /** Chosen students whose kept link has a key or code that a send with protection `none` would drop. */
  downgradeNames = $derived(this.sendsPdf ? [] : this.chosen.filter((s) => s.hasSubmission && downgrades(s.share, this.factor)).map((s) => s.name));
  undeliveredCount = $derived.by(() => this.#listing()?.students.filter((s) => undelivered(s.delivery)).length ?? 0);
  unclearCount = $derived.by(() => this.#listing()?.students.filter((s) => mailNeed(s.delivery) === 'unclear').length ?? 0);
  /** What to do about the students not reached: one hint per reason among them. */
  undeliveredHints = $derived.by(() => {
    const missed = (this.#listing()?.students ?? []).flatMap((s) => (s.delivery && undelivered(s.delivery) ? [s.delivery] : []));
    return {
      waiting: missed.some((d) => d.status === 'waiting'),
      link: missed.some((d) => unsentReason(d) === 'LINK'),
      address: missed.some((d) => d.status !== 'waiting' && unsentReason(d) !== 'LINK'),
    };
  });
  activeShares = $derived.by(() => (this.#listing()?.students.filter((s) => s.share).length ?? 0) + (this.#listing()?.orphans.length ?? 0));
  /** The send button's label key. */
  runLabelKey = $derived(RUN_LABELS[this.currentChannel.id]);
  /** Slips and the Mebis ZIP stay with the teacher, so there is nothing to preview before sending. */
  direct = $derived(this.currentChannel.id === 'slips' || this.currentChannel.id === 'mebis');

  blockedCount = (f: ShareFactor): number => incompatibleStudents(f, this.currentChannel, this.chosen.map((s) => s.student)).length;
  factorMuted = (f: ShareFactor): boolean => !this.currentChannel.factors.includes(f) || (this.chosen.length > 0 && this.blockedCount(f) === this.chosen.length);
  /** Whether everything a send needs is set, apart from what the page adds (an open AI suggestion, an objection deadline). */
  ready = $derived(!this.running && !this.stale && !this.waiting && this.selected.size > 0 && !this.setupMissing && (this.sendsPdf || !this.factorMuted(this.factor)));

  chooseChannel(id: ShareChannelId): void {
    this.channel = id;
    const next = SHARE_CHANNELS.find((c) => c.id === id);
    // Channels through a third party never carry a link that opens alone; a PDF channel has no factor to pick.
    if (next?.factors.length && !next.factors.includes(this.factor)) this.factor = next.factors.find((f) => !this.factorMuted(f)) ?? next.factors[0];
  }

  /** The send options as the form stands. */
  options(allowDowngrade: boolean): SendOptions {
    return {
      channel: this.currentChannel.id,
      factor: this.factor,
      expiryDays: this.expiry === 'keep' ? 'keep' : Number(this.expiry),
      allowDowngrade,
      studentKeys: this.selected,
      artemis: this.currentChannel.id === 'artemis' && this.artemisCourse ? { ...this.artemisCourse, mode: this.artemisMode } : undefined,
      language: this.language,
      includeCode: this.sendsMessage && !this.sendsPdf && this.factor !== 'none' && this.includeCode,
    };
  }

  /** The keys of *students* by whether they still need a message (`mailNeed`). */
  #keysOf(need: ReturnType<typeof mailNeed>, students = this.#listing()?.students ?? []): string[] {
    return students.filter((s) => s.hasSubmission && mailNeed(s.delivery) === need).map((s) => s.key);
  }

  /** The first selection of a page: who still needs a message among the *graded* students and those one was meant for already; a selection already made stays. */
  preselect(graded: ReadonlySet<string>): void {
    this.stale = false;
    if (this.selected.size) return;
    const candidates = this.#listing()?.students.filter((s) => graded.has(s.key) || s.delivery);
    this.selected = new Set(this.#keysOf('needed', candidates));
  }

  /** After a run *reload* loads the listing again. Then, for an e-mail run, only those of the chosen students stay ticked whose mail did not go out, so the next send continues with them. When it fails, nobody is known to need a mail: the selection is cleared and sending waits for a fresh listing. Returns whether the listing is current. */
  async settle(outcome: ShareOutcome, reload: () => Promise<boolean>): Promise<boolean> {
    if (!(await reload())) {
      this.selected = new Set();
      this.stale = true;
      return false;
    }
    if (outcome.channel === 'email') this.selected = new Set(this.#keysOf('needed', this.chosen));
    return true;
  }

  selectUnclear(): void {
    this.selected = new Set(this.#keysOf('unclear'));
  }

  selectUndelivered(): void {
    this.selected = new Set(this.#listing()?.students.filter((s) => s.hasSubmission && undelivered(s.delivery)).map((s) => s.key) ?? []);
  }

  /** Runs *send* with the progress bar and a guard against closing the tab; the outcome's file is saved. Throws what *send* throws. */
  async run(send: (progress: (phase: SharePhase, done?: number, total?: number) => void) => Promise<ShareOutcome>): Promise<ShareOutcome> {
    this.running = true;
    this.outcome = null;
    // Closing the tab mid-run would leave some students unserved.
    window.addEventListener('beforeunload', keepOpen);
    try {
      const outcome = await send((phase, done = 0, total = 0) => (this.progress = { phase, done, total }));
      this.outcome = outcome;
      saveDownload(outcome);
      return outcome;
    } finally {
      this.running = false;
      this.progress = null;
      window.removeEventListener('beforeunload', keepOpen);
    }
  }

  progressLabel(p: RunProgress): string {
    if (p.phase === 'solution') return translate('sharing.share.progress.solution');
    const vars = { done: p.done, total: p.total };
    if (p.phase === 'packing') return translate('sharing.share.progress.packing', vars);
    const email = this.currentChannel.id === 'email';
    if (p.phase === 'sending') return email ? translate('sharing.share.progress.sendingEmail', vars) : translate('sharing.share.progress.sendingArtemis', vars);
    return email ? translate('sharing.share.progress.preparing', vars) : translate('sharing.share.progress.encrypting', vars);
  }

  doneLabel(outcome: ShareOutcome): string {
    return translate(DONE[outcome.channel], { count: outcome.shared });
  }

  /** Shows returned mails live while the server watches (30 s), reading the mailbox every few seconds; *onUpdate* gets each new list. */
  async waitForBounces(deliveries: readonly ResultDeliveryInfo[], onUpdate: (deliveries: ResultDeliveryInfo[]) => void): Promise<void> {
    if (!this.#features().result_bounces) return;
    this.#waitAbort = new AbortController();
    this.waiting = { secondsLeft: 0 };
    window.addEventListener('beforeunload', keepOpen);
    try {
      await watchBounces(
        this.#owner(),
        deliveries,
        (next, secondsLeft) => {
          this.waiting = { secondsLeft };
          onUpdate(next);
        },
        this.#waitAbort.signal
      );
    } finally {
      this.waiting = null;
      this.#waitAbort = null;
      window.removeEventListener('beforeunload', keepOpen);
    }
  }

  /** Leaving mid-wait hands later bounces to the teacher's inbox. */
  stopWaiting(): void {
    if (!this.#waitAbort) return;
    this.#waitAbort.abort();
    closeResultDeliveries(this.#owner()).catch((err) => console.warn('Could not end the bounce window:', err));
  }
}

/** The listing with each student's newest delivery status from *deliveries*. */
export function withDeliveries<T extends ShareListing>(listing: T, deliveries: ResultDeliveryInfo[]): T {
  const byKey = latestDeliveries(deliveries);
  return { ...listing, deliveries, students: listing.students.map((s) => ({ ...s, delivery: byKey.get(s.key) ?? s.delivery })) };
}

function keepOpen(event: BeforeUnloadEvent) {
  event.preventDefault();
}

export function saveDownload(result: ShareOutcome): void {
  if (result.download) downloadBlob(new Blob([result.download.bytes as BlobPart], { type: result.download.type }), result.download.fileName);
}
