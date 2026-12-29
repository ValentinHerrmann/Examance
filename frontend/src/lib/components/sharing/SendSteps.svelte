<script lang="ts">
  /** The four numbered steps of a send page (issues #212, #427): students, channel, options, send; with the run's outcome, progress, bounce wait, the undelivered banner, the active links and the confirmations. The exam page and a criterion sheet's Send tab both render it; step 3 is the caller's, so exam-only options stay on the exam page. */
  import type { Snippet } from "svelte";
  import { t } from "#lib/i18n";
  import { Alert, Button, Card, ConfirmDialog, ProgressBar, actionIcons } from "#lib/components/ui";
  import type { ResultShareInfo } from "#lib/api/resultShares";
  import { featuresStore } from "#lib/stores/capabilities";
  import { saveDownload, type SendForm } from "#lib/sharing/sendForm.svelte";
  import type { ShareListing } from "#lib/sharing/sendRun";
  import DeliveryPreview from "./DeliveryPreview.svelte";
  import ShareChannel from "./ShareChannel.svelte";
  import StepHeading from "./StepHeading.svelte";
  import ShareStudents from "./ShareStudents.svelte";

  interface Props {
    form: SendForm;
    listing: ShareListing;
    /** Where the students' addresses are entered. */
    studentsHref: string;
    /** Extra conditions the page puts on sending (an open AI suggestion, an invalid objection deadline). */
    blocked?: boolean;
    /** The exam the results belong to: objection badges and updates; absent for a criterion sheet. */
    examId?: string;
    /** Students whose current link, with an open objection, a new link replaces (exams only). */
    keptNames?: string[];
    /** Added to the revoke-all confirmation (the exam names the objections it keeps). */
    revokeNote?: string;
    partialHint?: string;
    updatingId?: string | null;
    onSelectGraded: () => void;
    /** Loads the students again after the reload following a run failed. */
    onReload: () => unknown;
    /** Sends with the form as it stands; *allowDowngrade* is the teacher's confirmation for dropping a key or code. */
    onSend: (allowDowngrade: boolean) => void;
    onRevoke: (shareId: string) => void;
    onRevokeAll: () => Promise<void>;
    onUpdate?: (share: ResultShareInfo) => void;
    /** False once sending is no longer the page's main task (the exam's Review step after a first send). */
    runFilled?: boolean;
    /** Step 3: the options. */
    options: Snippet;
  }

  let { form, listing, studentsHref, blocked = false, examId, keptNames = [], revokeNote = "", partialHint, updatingId = null, onSelectGraded, onReload, onSend, onRevoke, onRevokeAll, onUpdate, runFilled = true, options }: Props = $props();

  let previewing = $state(false);
  // The send confirmation for slips when students with an open objection get a new link (issue #226); e-mail and Artemis name them in their preview.
  let confirmReplace = $state(false);
  let confirmDowngrade = $state(false);
  let confirmRevokeAll = $state(false);
  let revoking = $state(false);
  // Set only by the downgrade confirmation, for the one run it confirms.
  let downgradeConfirmed = false;
  // Dismissing hides the banner until the number of failed deliveries changes.
  let undeliveredDismissed = $state<number | null>(null);
  let canRun = $derived(form.ready && !blocked);

  function run() {
    if (form.downgradeNames.length > 0 && !downgradeConfirmed) {
      confirmDowngrade = true;
      return;
    }
    if (!form.direct) previewing = true;
    else if (keptNames.length > 0) confirmReplace = true;
    else start();
  }

  function start() {
    previewing = false;
    confirmReplace = false;
    const allow = downgradeConfirmed;
    downgradeConfirmed = false;
    onSend(allow);
  }

  async function revokeAll() {
    revoking = true;
    try {
      await onRevokeAll();
      confirmRevokeAll = false;
    } finally {
      revoking = false;
    }
  }
</script>

{#if form.outcome}
  {@const outcome = form.outcome}
  <Alert severity={outcome.warnings.length ? "warning" : "success"} title={form.doneLabel(outcome)}>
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
      {#if outcome.download}
        <Button size="sm" variant="outlined" severity="secondary" icon={actionIcons.download} onClick={() => saveDownload(outcome)}>
          {$t("sharing.share.downloadAgain")}
        </Button>
      {/if}
    {/snippet}
  </Alert>
{/if}

{#if form.waiting}
  <div aria-live="polite" class="flex flex-col gap-2">
    <ProgressBar label={$t("sharing.delivery.waiting")} />
    <p class="m-0 flex flex-wrap justify-between gap-2 text-sm">
      <span>{$t("sharing.delivery.waiting")}</span>
      {#if form.waiting.secondsLeft}<span class="tabular-nums text-muted">{$t("sharing.delivery.secondsLeft", { count: form.waiting.secondsLeft })}</span>{/if}
    </p>
    <p class="m-0 flex flex-wrap items-center justify-between gap-2 text-sm text-muted">
      {$t("sharing.delivery.closeHint")}
      <Button size="sm" variant="text" onClick={() => form.stopWaiting()}>{$t("sharing.delivery.stopWaiting")}</Button>
    </p>
  </div>
{/if}

{#if form.stale}
  <Alert severity="warning" title={$t("sharing.delivery.stale")}>
    <p>{$t("sharing.delivery.staleHint")}</p>
    {#snippet actions()}
      <Button size="sm" variant="outlined" severity="secondary" onClick={onReload}>{$t("sharing.delivery.reload")}</Button>
    {/snippet}
  </Alert>
{/if}

{#if form.undeliveredCount && !form.stale && !form.running && undeliveredDismissed !== form.undeliveredCount}
  <Alert severity="warning" title={$t("sharing.delivery.undelivered", { count: form.undeliveredCount })} onDismiss={() => (undeliveredDismissed = form.undeliveredCount)}>
    {#if form.undeliveredHints.waiting}<p>{$t("sharing.delivery.waitingHint")}</p>{/if}
    {#if form.undeliveredHints.link}<p>{$t("sharing.delivery.linkHint")}</p>{/if}
    {#if form.undeliveredHints.address}<p>{$t(examId ? "sharing.delivery.undeliveredHint" : "sharing.delivery.undeliveredHintSheet")}</p>{/if}
    {#snippet actions()}
      <Button size="sm" variant="outlined" severity="secondary" disabled={!!form.waiting} onClick={() => form.selectUndelivered()}>{$t("sharing.delivery.selectUndelivered")}</Button>
    {/snippet}
  </Alert>
{/if}

{#if form.unclearCount && !form.stale && !form.running}
  <Alert severity="warning" title={$t("sharing.delivery.unclear", { count: form.unclearCount })}>
    <p>{$t("sharing.delivery.unclearHint")}</p>
    {#snippet actions()}
      <Button size="sm" variant="outlined" severity="secondary" disabled={!!form.waiting} onClick={() => form.selectUnclear()}>{$t("sharing.delivery.selectUnclear")}</Button>
    {/snippet}
  </Alert>
{/if}

<!-- From lg the student list is on the left, channel, options and send on the right. -->
<!-- The right column sets the height; the list fills it and scrolls inside, so both columns end together. -->
<div class="grid min-w-0 grid-cols-1 gap-4 xl:gap-6 lg:grid-cols-[minmax(0,3fr)_minmax(20rem,2fr)]">
  <div class="relative min-w-0 lg:min-h-[24rem]">
    <Card class="flex flex-col lg:absolute lg:inset-0">
      <StepHeading n={1} title={$t("sharing.share.students")} />
      <ShareStudents
        fill
        {examId}
        overview={listing}
        selected={form.selected}
        running={form.running}
        onSelect={(next) => (form.selected = next)}
        {onSelectGraded}
        {onRevoke}
        {onUpdate}
        {partialHint}
        {updatingId}
      />
    </Card>
  </div>
  <div class="flex min-w-0 flex-col gap-4 xl:gap-6">
    <Card>
      <StepHeading n={2} title={$t("sharing.share.channel")} />
      <ShareChannel
        {studentsHref}
        students={listing.students}
        channel={form.currentChannel.id}
        unavailable={form.unavailable}
        running={form.running}
        sendsMessage={form.sendsMessage}
        onChoose={(id) => form.chooseChannel(id)}
        bind:artemisCourse={form.artemisCourse}
        bind:artemisMode={form.artemisMode}
        bind:language={form.language}
      />
    </Card>

    <Card>
      <StepHeading n={3} title={$t("sharing.page.options")} />
      {@render options()}
    </Card>

    <!-- Step 4 stays in view while scrolling through the steps above. -->
    <div class="sticky bottom-0 z-[1] rounded-xl lg:static border border-line bg-surface-raised p-2 xl:p-4 shadow-sm">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <StepHeading n={4} title={$t("sharing.page.send")} class="m-0" />
        <Button variant={runFilled ? "solid" : "outlined"} icon={form.sendsMessage ? actionIcons.send : actionIcons.share} loading={form.running} disabled={!canRun} onClick={run}>
          {$t(form.runLabelKey)} ({form.selected.size})
        </Button>
      </div>
      {#if form.running}
        {@const progress = form.progress}
        {@const label = progress ? form.progressLabel(progress) : ""}
        {@const known = progress && progress.phase !== "solution" && progress.total > 0}
        <div aria-live="polite" class="mt-3">
          <ProgressBar {label} value={known && progress ? progress.done : null} max={known && progress ? progress.total : 100} />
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
  <span class="text-sm text-muted">{$t("sharing.share.active")}: {form.activeShares || $t("sharing.share.activeNone")}</span>
  {#if form.activeShares}
    <Button size="sm" variant="outlined" severity="danger" icon={actionIcons.delete} disabled={form.running} onClick={() => (confirmRevokeAll = true)}>
      {$t("sharing.share.revokeAll")}
    </Button>
  {/if}
</div>

{#if previewing}
  <DeliveryPreview
    channel={form.currentChannel}
    students={form.chosen}
    factor={form.factor}
    language={form.language}
    includeCode={form.includeCode && form.factor !== "none" && !form.sendsPdf}
    artemis={form.artemisCourse ? { ...form.artemisCourse, mode: form.artemisMode } : null}
    {keptNames}
    sheet={!examId}
    onConfirm={start}
    onCancel={() => (previewing = false)}
  />
{/if}

<ConfirmDialog
  open={confirmDowngrade}
  title={$t("sharing.share.downgradeTitle")}
  message={$t("sharing.share.downgradeNote", { names: form.downgradeNames.join(", ") })}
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
  confirmText={$t(form.runLabelKey)}
  cancelText={$t("common.cancel")}
  onConfirm={start}
  onCancel={() => (confirmReplace = false)}
/>

<ConfirmDialog
  open={confirmRevokeAll}
  title={$t("sharing.share.revokeAll")}
  message={[$t("sharing.share.revokeAllConfirm", { count: form.activeShares }), revokeNote].filter(Boolean).join(" ")}
  confirmText={$t("sharing.share.revoke")}
  cancelText={$t("common.cancel")}
  severity="danger"
  role="alertdialog"
  busy={revoking}
  onConfirm={revokeAll}
  onCancel={() => (confirmRevokeAll = false)}
/>
