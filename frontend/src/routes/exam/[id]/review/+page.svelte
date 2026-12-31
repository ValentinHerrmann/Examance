<script lang="ts">
  import { failureText } from "#lib/utils/errorText";
  import { moduleEnabled } from "#lib/modules/modules";
  // Share results with students (issues #207, #212, docs/dev/result_sharing.md): a guided page in four numbered steps (`SendSteps`, shared with criterion sheets), then the delivery status and the active links. Options that do not fit the chosen students are muted with the reason.
  import { page } from "$app/state";
  import StudentLinks from "#lib/components/demo/StudentLinks.svelte";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import { filledButton } from "#lib/exam/examProgress";
  import { onDestroy, untrack } from "svelte";
  import { browser } from "$app/env";
  import { t } from "#lib/i18n";
  import { Alert, PageShell, Spinner } from "#lib/components/ui";
  import { examOwner, type ResultShareInfo } from "#lib/api/resultShares";
  import { loadReviewPrint } from "#lib/export/reviewPrintPrefs";
  import { dateInputValue, reviewDateValid, reviewDeadline } from "#lib/sharing/reviewItems";
  import { examHasReviews } from "#lib/sharing/reviewService";
  import { expiryLimitDays } from "#lib/sharing/sendRun";
  import { SendForm, withDeliveries } from "#lib/sharing/sendForm.svelte";
  import { loadShareOverview, republishShare, revokeShares, shareResults, type ShareOverview } from "#lib/sharing/shareService";
  import { featuresStore } from "#lib/stores/capabilities";
  import { resultsAreLocal } from "#lib/stores/storagePolicy";
  import { awaitSessionReady } from "#lib/stores/session";
  import { gradeHref, studentsHref } from "#lib/utils/links";
  import SendSteps from "#lib/components/sharing/SendSteps.svelte";
  import ShareOptions from "#lib/components/sharing/ShareOptions.svelte";
  import StickerSheetDialog from "#lib/components/sharing/StickerSheetDialog.svelte";

  let examId = $derived(page.params.id || "");

  let overview = $state.raw<ShareOverview | null>(null);
  const form = new SendForm(() => $featuresStore, () => overview, () => examOwner(examId));
  let includeSolution = $state(false);
  let includeGradingKey = $state(false);
  let includeStats = $state(false);
  // Objections (issue #226): off by default, two weeks preset.
  let reviewOn = $state(false);
  let reviewPrint = $state(loadReviewPrint("share"));
  let hasReviews = $state<boolean | null>(null);
  let reviewDate = $state(dateInputValue(14));
  let updatingId = $state<string | null>(null);
  let loading = $state(true);
  let error = $state("");
  let revokeWarnings = $state<string[]>([]);
  // Key slips print on top of this page, so its state (selection, channel, Artemis token) survives (issue #212).
  let printingKeys = $state(false);

  // Students whose current link, with an open objection, the new link replaces.
  let keptNames = $derived(form.sendsPdf ? [] : form.chosen.filter((s) => s.share?.reviewSubmittedAt).map((s) => s.name));
  let revokeKeptNames = $derived(overview?.students.filter((s) => s.share?.reviewSubmittedAt).map((s) => s.name) ?? []);
  let limitDays = $derived(expiryLimitDays(form.expiry, form.chosen));
  let reviewValid = $derived(!reviewOn || form.sendsPdf || (reviewDateValid(reviewDate, limitDays) && reviewDeadline(reviewDate, limitDays) !== null));
  // Open AI suggestions keep results in the app (issue #361); the reason is shown above the steps.
  let agentOpen = $derived(overview?.unconfirmedAgentScores ?? 0);

  let sent = $derived(!!overview && (overview.students.some((s) => s.share) || overview.orphans.length > 0 || overview.deliveries.length > 0));
  let filled = $derived(filledButton("review", { loaded: !!overview || !loading, status: overview ? { done: sent } : undefined }));

  const gradedKeys = (o: ShareOverview) => new Set(o.students.filter((s) => s.hasSubmission && s.state !== "ungraded").map((s) => s.key));

  /** Loads the students again; false when that failed and the old list stays. */
  async function reload(): Promise<boolean> {
    loading = true;
    try {
      await awaitSessionReady();
      overview = await loadShareOverview(examId);
      hasReviews = await examHasReviews(examId);
      form.preselect(gradedKeys(overview));
      return true;
    } catch (err) {
      error = failureText($t("sharing.errors.load"), err);
      return false;
    } finally {
      loading = false;
    }
  }

  onDestroy(() => form.stopWaiting());

  async function send(allowDowngrade: boolean) {
    error = "";
    try {
      const sendsPdf = form.sendsPdf;
      const outcome = await form.run((progress) =>
        shareResults(
          {
            ...form.options(allowDowngrade),
            examId,
            includeSolution: includeSolution && !sendsPdf && !!overview?.solutionAvailable,
            includeGradingKey: includeGradingKey && !sendsPdf,
            includeStats: includeStats && !sendsPdf && !!overview?.statsCount,
            reviewUntil: reviewOn && !sendsPdf && moduleEnabled("objections") ? reviewDeadline(reviewDate, limitDays) : null,
            reviewPrint,
          },
          progress
        )
      );
      const current = await form.settle(outcome, reload);
      if (current && outcome.channel === "email" && overview) void form.waitForBounces(overview.deliveries, (deliveries) => overview && (overview = withDeliveries(overview, deliveries)));
    } catch (err) {
      error = failureText($t("sharing.errors.share"), err);
    }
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
      error = failureText($t("sharing.errors.revoke"), err);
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
      error = failureText($t("review.students.updateFailed"), err);
    } finally {
      updatingId = null;
    }
  }

  async function revokeAll() {
    error = "";
    revokeWarnings = [];
    try {
      const all = [...(overview?.students.flatMap((s) => (s.share ? [s.share] : [])) ?? []), ...(overview?.orphans ?? [])];
      revokeWarnings = await revokeShares(examId, all, true);
      await reload();
    } catch (err) {
      error = failureText($t("sharing.errors.revoke"), err);
    }
  }

  $effect.pre(() => {
    const id = examId;
    if (browser && id) untrack(() => void reload());
  });
</script>

<PageShell width="fluid">
  <ExamPageHeader {examId} step="review" title={$t("sharing.share.title")} hint={$t("sharing.share.intro")} taskOpen={filled !== "next"} helpTopic="stats" />

  <div class="flex min-w-0 flex-col gap-4 xl:gap-6">
    {#if resultsAreLocal()}
      <Alert severity="info">{$t("sharing.share.hybridNote")}</Alert>
    {/if}
    {#if agentOpen > 0}<Alert severity="warning">{$t("grading.agent.releaseBlocked", { count: agentOpen })}</Alert>{/if}
    {#if overview?.uncheckedSheets.length}
      <Alert severity="warning">
        {$t("grading.agent.layersWaiting", { count: overview.uncheckedSheets.length })}
        <span class="flex flex-wrap gap-x-3">
          {#each overview.uncheckedSheets as sheet (sheet.submissionId)}<a class="link" href={gradeHref(examId, { submissionId: sheet.submissionId, view: "full" })}>{sheet.name}</a>{/each}
        </span>
      </Alert>
    {/if}
    {#if error}<Alert severity="danger">{error}</Alert>{/if}
    {#if revokeWarnings.length}
      <Alert severity="warning" title={$t("review.warnings.revokeSkipped")} onDismiss={() => (revokeWarnings = [])}>
        <ul class="m-0 list-disc pl-5">
          {#each revokeWarnings as warning}<li>{warning}</li>{/each}
        </ul>
      </Alert>
    {/if}

    {#if loading && !overview}
      <div class="flex items-center gap-2 text-sm text-muted"><Spinner />{$t("sharing.share.loading")}</div>
    {:else if overview}
      <SendSteps
        {form}
        listing={overview}
        studentsHref={studentsHref(examId)}
        blocked={loading || agentOpen > 0 || !reviewValid}
        {examId}
        {keptNames}
        revokeNote={revokeKeptNames.length ? $t("review.replace.revokeNote", { names: revokeKeptNames.join(", ") }) : ""}
        {updatingId}
        runFilled={filled === "send"}
        onReload={reload}
        onSelectGraded={() => overview && (form.selected = gradedKeys(overview))}
        onSend={send}
        onRevoke={revoke}
        onRevokeAll={revokeAll}
        onUpdate={updateShare}
      >
        {#snippet options()}
          <ShareOptions
            running={form.running}
            sendsPdf={form.sendsPdf}
            sendsMessage={form.sendsMessage}
            solutionAvailable={overview?.solutionAvailable ?? false}
            statsCount={overview?.statsCount ?? 0}
            blockedCount={form.blockedCount}
            factorMuted={form.factorMuted}
            chosenCount={form.chosen.length}
            onPrintKeys={() => (printingKeys = true)}
            bind:factor={form.factor}
            bind:includeCode={form.includeCode}
            bind:includeSolution
            bind:includeGradingKey
            bind:includeStats
            bind:expiry={() => form.expiry, (v) => (form.expiryChoice = v)}
            keptRange={form.keptRange}
            {limitDays}
            bind:reviewOn
            bind:reviewDate
            bind:reviewPrint
            {hasReviews}
          />
        {/snippet}
      </SendSteps>
    {/if}
    {#if __IS_DEMO__}<StudentLinks />{/if}
  </div>
</PageShell>

{#if printingKeys}
  <StickerSheetDialog {examId} keysOnly onClose={() => (printingKeys = false)} />
{/if}
