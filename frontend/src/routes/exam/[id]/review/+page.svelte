<script lang="ts">
  // Share results with students (issues #207, #212, docs/dev/result_sharing.md): a guided page in four numbered steps, then the delivery status and the active links. Options that do not fit the chosen students are muted with the reason.
  import { page } from "$app/state";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import { onDestroy, untrack } from "svelte";
  import { browser } from "$app/env";
  import { t } from "#lib/i18n";
  import type { Locale } from "#lib/i18n/types";
  import { Alert, Button, Card, ConfirmDialog, PageShell, Spinner, actionIcons } from "#lib/components/ui";
  import { downloadBlob } from "#lib/utils/download";
  import { closeResultDeliveries, type ResultShareInfo } from "#lib/api/resultShares";
  import type { ArtemisCourse } from "#lib/api/integrations";
  import { watchBounces } from "#lib/sharing/delivery";
  import { channelUnavailable, incompatibleStudents, sendsPdf as channelSendsPdf, SHARE_CHANNELS, type ArtemisMode, type ShareChannelId } from "#lib/sharing/channels";
  import type { ShareFactor } from "#lib/sharing/shareCrypto";
  import { loadReviewPrint } from "#lib/export/reviewPrintPrefs";
  import { dateInputValue, reviewDateValid, reviewDeadline } from "#lib/sharing/reviewItems";
  import { examHasReviews } from "#lib/sharing/reviewService";
  import {
    DEFAULT_EXPIRY_DAYS,
    downgrades,
    expiryLimitDays,
    keptExpiryRange,
    loadShareOverview,
    republishShare,
    latestDeliveries,
    revokeShares,
    shareResults,
    undelivered,
    type ShareOutcome,
    type SharePhase,
    type ShareOverview,
  } from "#lib/sharing/shareService";
  import { featuresStore } from "#lib/stores/capabilities";
  import { resultsAreLocal } from "#lib/stores/storagePolicy";
  import { awaitSessionReady } from "#lib/stores/session";
  import DeliveryPreview from "#lib/components/sharing/DeliveryPreview.svelte";
  import ShareStudents from "#lib/components/sharing/ShareStudents.svelte";
  import ShareChannel from "#lib/components/sharing/ShareChannel.svelte";
  import ShareOptions from "#lib/components/sharing/ShareOptions.svelte";
  import StickerSheetDialog from "#lib/components/sharing/StickerSheetDialog.svelte";

  let examId = $derived(page.params.id || "");

  let overview = $state.raw<ShareOverview | null>(null);
  let selected = $state.raw<Set<string>>(new Set());
  let channel = $state<ShareChannelId>("slips");
  let factor = $state<ShareFactor>("none");
  // Null: automatic ("keep" when a chosen student has a link that is kept, else the default); a teacher's pick wins (issue #310).
  let expiryChoice = $state<string | null>(null);
  let includeSolution = $state(false);
  let includeGradingKey = $state(false);
  let includeStats = $state(false);
  // Students are addressed in German unless the teacher picks otherwise; the UI language does not decide it.
  let language = $state<Locale>("de");
  let includeCode = $state(false);
  // Objections (issue #226): off by default, two weeks preset.
  let reviewOn = $state(false);
  let reviewPrint = $state(loadReviewPrint("share"));
  let hasReviews = $state<boolean | null>(null);
  let reviewDate = $state(dateInputValue(14));
  let updatingId = $state<string | null>(null);
  let loading = $state(true);
  let running = $state(false);
  // Sending a class can take minutes: phase and count drive a filling bar and an "x of y" label.
  let progress = $state<{ phase: SharePhase; done: number; total: number } | null>(null);
  let error = $state("");
  let outcome = $state.raw<ShareOutcome | null>(null);
  let confirmRevokeAll = $state(false);
  // The send confirmation for slips when students with an open objection get a new link (issue #226); e-mail and Artemis name them in their preview.
  let confirmReplace = $state(false);
  let confirmDowngrade = $state(false);
  // Set only by the downgrade confirmation, for the one run it confirms.
  let downgradeConfirmed = false;
  let revokeWarnings = $state<string[]>([]);
  let artemisCourse = $state.raw<ArtemisCourse | null>(null);
  let artemisMode = $state<ArtemisMode>("link");
  let previewing = $state(false);
  let revoking = $state(false);
  // Key slips print on top of this page, so its state (selection, channel, Artemis token) survives (issue #212).
  let printingKeys = $state(false);
  // After an e-mail run the page waits for returned mails (issue #221); later ones are mailed to the teacher.
  let waiting = $state<{ secondsLeft: number } | null>(null);
  let waitAbort: AbortController | null = null;

  const progressClass =
    "block h-3 w-full appearance-none overflow-hidden rounded-md bg-surface-inset [&::-moz-progress-bar]:bg-primary [&::-webkit-progress-bar]:bg-surface-inset [&::-webkit-progress-value]:bg-primary";
  const DONE = { slips: "sharing.share.done", email: "sharing.channels.email.done", artemis: "sharing.channels.artemis.done", mebis: "sharing.channels.mebis.done" } as const;

  // Every channel is listed; one the account or server cannot use is greyed out with its reason.
  let unavailable = $derived(new Map(SHARE_CHANNELS.map((c) => [c.id, channelUnavailable(c, $featuresStore)])));
  let currentChannel = $derived(SHARE_CHANNELS.find((c) => c.id === channel && !unavailable.get(c.id)) ?? SHARE_CHANNELS[0]);
  // Artemis PDF mode makes no link, so neither a factor nor the solution applies.
  let sendsPdf = $derived(channelSendsPdf(currentChannel.id, artemisMode));
  // E-mail and Artemis write a message to each student; slips and the Mebis ZIP do not.
  let sendsMessage = $derived(currentChannel.id === "email" || currentChannel.id === "artemis");
  let setupMissing = $derived(currentChannel.id === "artemis" && !artemisCourse);
  let chosenStudents = $derived(overview?.students.filter((s) => selected.has(s.key)).map((s) => s.student) ?? []);
  let blockedCount = (f: ShareFactor) => incompatibleStudents(f, currentChannel, chosenStudents).length;
  let factorMuted = (f: ShareFactor) => !currentChannel.factors.includes(f) || (chosenStudents.length > 0 && blockedCount(f) === chosenStudents.length);
  // Dismissing hides the banner until the number of failed deliveries changes.
  let undeliveredDismissed = $state<number | null>(null);
  let undeliveredCount = $derived(overview?.students.filter((s) => undelivered(s.delivery)).length ?? 0);
  let activeShares = $derived((overview?.students.filter((s) => s.share).length ?? 0) + (overview?.orphans.length ?? 0));
  // Students whose current link, with an open objection, the new link replaces.
  let keptNames = $derived(sendsPdf ? [] : (overview?.students.filter((s) => selected.has(s.key) && s.share?.reviewSubmittedAt).map((s) => s.name) ?? []));
  let revokeKeptNames = $derived(overview?.students.filter((s) => s.share?.reviewSubmittedAt).map((s) => s.name) ?? []);
  let revokeMessage = $derived([$t("sharing.share.revokeAllConfirm", { count: activeShares }), revokeKeptNames.length ? $t("review.replace.revokeNote", { names: revokeKeptNames.join(", ") }) : ""].filter(Boolean).join(" "));
  let chosenShareStudents = $derived(overview?.students.filter((s) => selected.has(s.key)) ?? []);
  let keptRange = $derived(keptExpiryRange(chosenShareStudents));
  let expiry = $derived(expiryChoice === "keep" && !keptRange ? String(DEFAULT_EXPIRY_DAYS) : (expiryChoice ?? (keptRange ? "keep" : String(DEFAULT_EXPIRY_DAYS))));
  let limitDays = $derived(expiryLimitDays(expiry, chosenShareStudents));
  let downgradeNames = $derived(sendsPdf ? [] : chosenShareStudents.filter((s) => s.hasSubmission && downgrades(s.share, factor)).map((s) => s.name));
  let reviewValid = $derived(!reviewOn || sendsPdf || (reviewDateValid(reviewDate, limitDays) && reviewDeadline(reviewDate, limitDays) !== null));
  // Open AI suggestions keep results in the app (issue #361); the reason is shown above the steps.
  let agentOpen = $derived(overview?.unconfirmedAgentScores ?? 0);
  let canRun = $derived(!running && !waiting && !loading && agentOpen === 0 && selected.size > 0 && !setupMissing && reviewValid && (sendsPdf || !factorMuted(factor)));

  function chooseChannel(id: ShareChannelId) {
    channel = id;
    const next = SHARE_CHANNELS.find((c) => c.id === id);
    // Channels through a third party never carry a link that opens alone; a PDF channel has no factor to pick.
    if (next?.factors.length && !next.factors.includes(factor)) factor = next.factors.find((f) => !factorMuted(f)) ?? next.factors[0];
  }

  function run() {
    if (downgradeNames.length > 0 && !downgradeConfirmed) {
      confirmDowngrade = true;
      return;
    }
    // Slips and the Mebis ZIP stay with the teacher, so there is nothing to preview before sending, except which open objections a new link keeps.
    const direct = currentChannel.id === "slips" || currentChannel.id === "mebis";
    if (!direct) previewing = true;
    else if (keptNames.length > 0) confirmReplace = true;
    else start();
  }

  const gradedKeys = (o: ShareOverview) => new Set(o.students.filter((s) => s.hasSubmission && s.state !== "ungraded").map((s) => s.key));

  async function reload() {
    loading = true;
    try {
      await awaitSessionReady();
      overview = await loadShareOverview(examId);
      hasReviews = await examHasReviews(examId);
      if (!selected.size) selected = gradedKeys(overview);
    } catch (err) {
      error = `${$t("sharing.errors.load")} ${err instanceof Error ? err.message : ""}`.trim();
    } finally {
      loading = false;
    }
  }

  function selectUndelivered() {
    selected = new Set(overview?.students.filter((s) => s.hasSubmission && undelivered(s.delivery)).map((s) => s.key) ?? []);
  }

  /** Shows returned mails live while the server watches (30 s), reading the mailbox every few seconds. */
  async function waitForBounces() {
    if (!overview || !$featuresStore.result_bounces) return;
    waitAbort = new AbortController();
    waiting = { secondsLeft: 0 };
    window.addEventListener("beforeunload", keepOpen);
    try {
      await watchBounces(
        examId,
        overview.deliveries,
        (deliveries, secondsLeft) => {
          waiting = { secondsLeft };
          if (overview) {
            const byKey = latestDeliveries(deliveries);
            overview = { ...overview, deliveries, students: overview.students.map((s) => ({ ...s, delivery: byKey.get(s.key) ?? s.delivery })) };
          }
        },
        waitAbort.signal
      );
    } finally {
      waiting = null;
      waitAbort = null;
      window.removeEventListener("beforeunload", keepOpen);
    }
  }

  /** Leaving mid-wait hands later bounces to the teacher's inbox. */
  function stopWaiting() {
    if (!waitAbort) return;
    waitAbort.abort();
    closeResultDeliveries(examId).catch((err) => console.warn("Could not end the bounce window:", err));
  }

  onDestroy(stopWaiting);

  async function start() {
    previewing = false;
    confirmReplace = false;
    const allowDowngrade = downgradeConfirmed;
    downgradeConfirmed = false;
    running = true;
    // Closing the tab mid-run would leave some students unserved.
    window.addEventListener("beforeunload", keepOpen);
    error = "";
    outcome = null;
    try {
      outcome = await shareResults(
        {
          examId,
          channel: currentChannel.id,
          factor,
          expiryDays: expiry === "keep" ? "keep" : Number(expiry),
          allowDowngrade,
          studentKeys: selected,
          includeSolution: includeSolution && !sendsPdf && !!overview?.solutionAvailable,
          includeGradingKey: includeGradingKey && !sendsPdf,
          includeStats: includeStats && !sendsPdf && !!overview?.statsAvailable,
          artemis: currentChannel.id === "artemis" && artemisCourse ? { ...artemisCourse, mode: artemisMode } : undefined,
          language,
          includeCode: sendsMessage && !sendsPdf && factor !== "none" && includeCode,
          reviewUntil: reviewOn && !sendsPdf ? reviewDeadline(reviewDate, limitDays) : null,
          reviewPrint,
        },
        (phase, done = 0, total = 0) => (progress = { phase, done, total })
      );
      saveDownload(outcome);
      await reload();
      if (outcome.channel === "email") void waitForBounces();
    } catch (err) {
      error = `${$t("sharing.errors.share")} ${err instanceof Error ? err.message : ""}`.trim();
    } finally {
      running = false;
      progress = null;
      window.removeEventListener("beforeunload", keepOpen);
    }
  }

  function keepOpen(event: BeforeUnloadEvent) {
    event.preventDefault();
  }

  function progressLabel(p: { phase: SharePhase; done: number; total: number }): string {
    if (p.phase === "solution") return $t("sharing.share.progress.solution");
    const vars = { done: p.done, total: p.total };
    if (p.phase === "packing") return $t("sharing.share.progress.packing", vars);
    if (p.phase === "sending") return currentChannel.id === "email" ? $t("sharing.share.progress.sendingEmail", vars) : $t("sharing.share.progress.sendingArtemis", vars);
    return currentChannel.id === "email" ? $t("sharing.share.progress.preparing", vars) : $t("sharing.share.progress.encrypting", vars);
  }

  function saveDownload(result: ShareOutcome) {
    if (result.download) downloadBlob(new Blob([result.download.bytes as BlobPart], { type: result.download.type }), result.download.fileName);
  }

  async function revoke(shareId: string) {
    error = "";
    revokeWarnings = [];
    const share = overview?.students.find((s) => s.share?.id === shareId)?.share ?? overview?.orphans.find((o) => o.id === shareId);
    if (!share) return;
    try {
      revokeWarnings = await revokeShares(examId, [share]);
      await reload();
    } catch (err) {
      error = `${$t("sharing.errors.revoke")} ${err instanceof Error ? err.message : ""}`.trim();
    }
  }

  /** Re-renders one student's PDF with the current scores under the same link. */
  async function updateShare(share: ResultShareInfo) {
    updatingId = share.id;
    error = "";
    try {
      await republishShare(examId, share);
      await reload();
    } catch (err) {
      error = `${$t("review.students.updateFailed")} ${err instanceof Error ? err.message : ""}`.trim();
    } finally {
      updatingId = null;
    }
  }

  async function revokeAll() {
    revoking = true;
    error = "";
    revokeWarnings = [];
    try {
      const all = [...(overview?.students.flatMap((s) => (s.share ? [s.share] : [])) ?? []), ...(overview?.orphans ?? [])];
      revokeWarnings = await revokeShares(examId, all, true);
      confirmRevokeAll = false;
      await reload();
    } catch (err) {
      error = `${$t("sharing.errors.revoke")} ${err instanceof Error ? err.message : ""}`.trim();
    } finally {
      revoking = false;
    }
  }

  let runLabel = $derived(
    currentChannel.id === "slips" ? $t("sharing.share.run") : currentChannel.id === "mebis" ? $t("sharing.channels.mebis.run") : $t("sharing.share.runDelivery"),
  );

  $effect.pre(() => {
    const id = examId;
    if (browser && id) untrack(() => void reload());
  });
</script>

{#snippet step(n: number, title: string)}
  <span class="inline-flex items-center gap-2">
    <span class="inline-flex size-6 items-center justify-center rounded-full bg-highlight text-sm font-semibold text-on-highlight tabular-nums">{n}</span>
    {title}
  </span>
{/snippet}

<PageShell width="fluid">
  <ExamPageHeader {examId} step="review" title={$t("sharing.share.title")} hint={$t("sharing.share.intro")} helpTopic="stats" />

  <div class="flex min-w-0 flex-col gap-4 xl:gap-6">
    {#if resultsAreLocal()}
      <Alert severity="info">{$t("sharing.share.hybridNote")}</Alert>
    {/if}
    {#if agentOpen > 0}<Alert severity="warning">{$t("grading.agent.releaseBlocked", { count: agentOpen })}</Alert>{/if}
    {#if error}<Alert severity="danger">{error}</Alert>{/if}
    {#if revokeWarnings.length}
      <Alert severity="warning" title={$t("review.warnings.revokeSkipped")} onDismiss={() => (revokeWarnings = [])}>
        <ul class="m-0 list-disc pl-5">
          {#each revokeWarnings as warning}<li>{warning}</li>{/each}
        </ul>
      </Alert>
    {/if}

    {#if outcome}
      <Alert severity={outcome.warnings.length ? "warning" : "success"} title={$t(DONE[outcome.channel], { count: outcome.shared })}>
        {#if outcome.warnings.length}
          <p>{$t("sharing.share.doneWithWarnings")}</p>
          <ul class="list-disc pl-5">
            {#each outcome.warnings as warning}<li>{warning}</li>{/each}
          </ul>
        {/if}
        {#if outcome.channel === "email" && !$featuresStore.result_bounces}
          <p class="text-sm">{$t("sharing.delivery.notMonitored")}</p>
        {/if}
        {#snippet actions()}
          {#if outcome?.download}
            <Button size="sm" variant="outlined" severity="secondary" icon={actionIcons.download} onClick={() => outcome && saveDownload(outcome)}>
              {$t("sharing.share.downloadAgain")}
            </Button>
          {/if}
        {/snippet}
      </Alert>
    {/if}

    {#if waiting}
      <div aria-live="polite" class="flex flex-col gap-2">
        <progress class={progressClass} aria-label={$t("sharing.delivery.waiting")}></progress>
        <p class="m-0 flex flex-wrap justify-between gap-2 text-sm">
          <span>{$t("sharing.delivery.waiting")}</span>
          {#if waiting.secondsLeft}<span class="tabular-nums text-muted">{$t("sharing.delivery.secondsLeft", { count: waiting.secondsLeft })}</span>{/if}
        </p>
        <p class="m-0 flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
          {$t("sharing.delivery.closeHint")}
          <Button size="sm" variant="text" onClick={stopWaiting}>{$t("sharing.delivery.stopWaiting")}</Button>
        </p>
      </div>
    {/if}

    {#if undeliveredCount && !running && undeliveredDismissed !== undeliveredCount}
      <Alert severity="warning" title={$t("sharing.delivery.undelivered", { count: undeliveredCount })} onDismiss={() => (undeliveredDismissed = undeliveredCount)}>
        <p>{$t("sharing.delivery.undeliveredHint")}</p>
        {#snippet actions()}
          <Button size="sm" variant="outlined" severity="secondary" disabled={!!waiting} onClick={selectUndelivered}>{$t("sharing.delivery.selectUndelivered")}</Button>
        {/snippet}
      </Alert>
    {/if}

    {#if loading && !overview}
      <div class="flex items-center gap-2 text-sm text-muted"><Spinner />{$t("sharing.share.loading")}</div>
    {:else if overview}
      <!-- From xl the student list is on the left, channel, options and send on the right. -->
      <!-- The right column sets the height; the list fills it and scrolls inside, so both columns end together. -->
      <div class="grid min-w-0 grid-cols-1 gap-4 xl:gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(20rem,2fr)]">
        <div class="relative min-w-0 lg:min-h-[24rem]">
      <Card class="flex flex-col lg:absolute lg:inset-0">
        <h2 class="mt-0 mb-4 text-base font-semibold">{@render step(1, $t("sharing.share.students"))}</h2>
        <ShareStudents
          fill
          {examId}
          {overview}
          {selected}
          {running}
          onSelect={(next) => (selected = next)}
          onSelectGraded={() => overview && (selected = gradedKeys(overview))}
          onRevoke={revoke}
          onUpdate={updateShare}
          {updatingId}
        />
      </Card>

        </div>
        <div class="flex min-w-0 flex-col gap-4 xl:gap-6">
      <Card>
        <h2 class="mt-0 mb-4 text-base font-semibold">{@render step(2, $t("sharing.share.channel"))}</h2>
        <ShareChannel
          {examId}
          students={overview.students}
          channel={currentChannel.id}
          {unavailable}
          {running}
          {sendsMessage}
          onChoose={chooseChannel}
          bind:artemisCourse
          bind:artemisMode
          bind:language
        />
      </Card>

      <Card>
        <h2 class="mt-0 mb-4 text-base font-semibold">{@render step(3, $t("sharing.page.options"))}</h2>
        <ShareOptions
          {running}
          {sendsPdf}
          {sendsMessage}
          solutionAvailable={overview.solutionAvailable}
          statsAvailable={overview.statsAvailable}
          {blockedCount}
          {factorMuted}
          chosenCount={chosenStudents.length}
          onPrintKeys={() => (printingKeys = true)}
          bind:factor
          bind:includeCode
          bind:includeSolution
          bind:includeGradingKey
          bind:includeStats
          bind:expiry={() => expiry, (v) => (expiryChoice = v)}
          {keptRange}
          {limitDays}
          bind:reviewOn
          bind:reviewDate
          bind:reviewPrint
          {hasReviews}
        />
      </Card>

      <!-- Step 4 stays in view while scrolling through the steps above. -->
      <div class="sticky bottom-0 z-[1] rounded-xl lg:static border border-line bg-surface-raised p-2 xl:p-4 shadow-sm">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="m-0 text-base font-semibold">{@render step(4, $t("sharing.page.send"))}</h2>
          <Button icon={sendsMessage ? actionIcons.send : actionIcons.share} loading={running} disabled={!canRun} onClick={run}>
            {runLabel} ({selected.size})
          </Button>
        </div>
        {#if running}
          {@const label = progress ? progressLabel(progress) : ""}
          {@const known = progress && progress.phase !== "solution" && progress.total > 0}
          <div aria-live="polite" class="mt-3">
            {#if known && progress}
              <progress class={progressClass} value={progress.done} max={progress.total} aria-label={label}></progress>
            {:else}
              <progress class={progressClass} aria-label={label}></progress>
            {/if}
            <p class="mt-2 flex flex-wrap justify-between gap-2 text-sm">
              <span>{label}</span>
              {#if known && progress}<span class="tabular-nums text-muted">{Math.round((progress.done / progress.total) * 100)} %</span>{/if}
            </p>
            <p class="m-0 text-sm text-muted">{$t("sharing.share.progress.keepOpen")}</p>
          </div>
        {/if}
      </div>

        </div>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4">
        <span class="text-sm text-muted">{$t("sharing.share.active")}: {activeShares || $t("sharing.share.activeNone")}</span>
        {#if activeShares}
          <Button size="sm" variant="outlined" severity="danger" icon={actionIcons.delete} disabled={running} onClick={() => (confirmRevokeAll = true)}>
            {$t("sharing.share.revokeAll")}
          </Button>
        {/if}
      </div>
    {/if}
  </div>
</PageShell>

{#if previewing && overview}
  <DeliveryPreview
    channel={currentChannel}
    students={overview.students.filter((s) => selected.has(s.key))}
    {factor}
    {language}
    includeCode={includeCode && factor !== "none" && !sendsPdf}
    artemis={artemisCourse ? { ...artemisCourse, mode: artemisMode } : null}
    {keptNames}
    onConfirm={start}
    onCancel={() => (previewing = false)}
  />
{/if}

{#if printingKeys}
  <StickerSheetDialog {examId} keysOnly onClose={() => (printingKeys = false)} />
{/if}

<ConfirmDialog
  open={confirmDowngrade}
  title={$t("sharing.share.downgradeTitle")}
  message={$t("sharing.share.downgradeNote", { names: downgradeNames.join(", ") })}
  confirmText={$t("sharing.share.downgradeConfirm")}
  cancelText={$t("common.cancel")}
  onConfirm={() => {
    confirmDowngrade = false;
    downgradeConfirmed = true;
    run();
  }}
  onCancel={() => (confirmDowngrade = false)}
/>

<ConfirmDialog
  open={confirmReplace}
  title={$t("review.replace.title")}
  message={$t("review.replace.note", { names: keptNames.join(", ") })}
  confirmText={runLabel}
  cancelText={$t("common.cancel")}
  onConfirm={start}
  onCancel={() => (confirmReplace = false)}
/>

<ConfirmDialog
  open={confirmRevokeAll}
  title={$t("sharing.share.revokeAll")}
  message={revokeMessage}
  confirmText={$t("sharing.share.revoke")}
  cancelText={$t("common.cancel")}
  severity="danger"
  role="alertdialog"
  busy={revoking}
  onConfirm={revokeAll}
  onCancel={() => (confirmRevokeAll = false)}
/>
