<script lang="ts">
  /** Sending the filled criterion sheets to students (issue #427, docs/dev/criterion_sheets.md): the exam send page's four steps (`SendSteps`) with the options that apply to a sheet (protection, code in the message, expiry); objections, solution, grading key and class statistics are exam-only and not offered. Fully graded students are preselected. */
  import { failureText } from "#lib/utils/errorText";
  import { onDestroy, untrack } from "svelte";
  import { t } from "#lib/i18n";
  import { Alert, Spinner } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { MarkWriter } from "#lib/gradebook/markWriter.svelte";
  import type { PlanRow } from "#lib/gradebook/sheetPlan";
  import { revokeAllResultShares, revokeResultShare } from "#lib/api/resultShares";
  import { SendForm, withDeliveries } from "#lib/sharing/sendForm.svelte";
  import { loadSheetShareListing, shareSheets, type SheetShareListing, type SheetUseSource } from "#lib/sharing/sheetShare";
  import { featuresStore } from "#lib/stores/capabilities";
  import { resultsAreLocal } from "#lib/stores/storagePolicy";
  import { courseHref } from "#lib/utils/links";
  import SendSteps from "#lib/components/sharing/SendSteps.svelte";
  import ShareOptions from "#lib/components/sharing/ShareOptions.svelte";

  interface Props {
    courseId: string;
    courseTitle: string;
    group: string;
    title: string;
    scheme: GradingScheme;
    items: readonly GradeItemRecord[];
    members: readonly CourseMember[];
    rows: readonly PlanRow[];
    writer: MarkWriter;
  }

  let { courseId, courseTitle, group, title, scheme, items, members, rows, writer }: Props = $props();

  let listing = $state.raw<SheetShareListing | null>(null);
  let loading = $state(true);
  let error = $state("");
  const form = new SendForm(() => $featuresStore, () => listing, () => listing?.owner ?? { kind: "sheet", courseId, scopeKey: "" });

  const source = (): SheetUseSource => ({ courseId, courseTitle, group, title, items, members, rows, scheme, entryOf: (i, s) => writer.entryOf(i, s) });
  const gradedKeys = (l: SheetShareListing) => new Set(l.students.filter((s) => s.state === "complete").map((s) => s.key));

  /** Loads the students again; false when that failed and the old list stays. */
  async function reload(): Promise<boolean> {
    loading = true;
    try {
      listing = await loadSheetShareListing(source());
      form.preselect(gradedKeys(listing));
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
      const outcome = await form.run((progress) => shareSheets(source(), form.options(allowDowngrade), progress));
      const current = await form.settle(outcome, reload);
      if (current && outcome.channel === "email" && listing) void form.waitForBounces(listing.deliveries, (deliveries) => listing && (listing = withDeliveries(listing, deliveries)));
    } catch (err) {
      error = failureText($t("sharing.errors.share"), err);
    }
  }

  async function revoke(shareId: string | null) {
    if (!listing) return;
    error = "";
    try {
      if (shareId) await revokeResultShare(listing.owner, shareId);
      else await revokeAllResultShares(listing.owner);
      await reload();
    } catch (err) {
      error = failureText($t("sharing.errors.revoke"), err);
    }
  }

  $effect.pre(() => {
    if (group) untrack(() => void reload());
  });
</script>

<div class="flex min-w-0 flex-col gap-4 xl:gap-6">
  <p class="m-0 text-sm text-muted">{$t("gradebook.sheetUse.send.intro")}</p>
  {#if resultsAreLocal()}
    <Alert severity="info">{$t("sharing.share.hybridNote")}</Alert>
  {/if}
  {#if listing?.unconfirmedAgent}<Alert severity="warning">{$t("gradebook.sheetUse.send.agentBlocked", { count: listing.unconfirmedAgent })}</Alert>{/if}
  {#if error}<Alert severity="danger">{error}</Alert>{/if}

  {#if loading && !listing}
    <div class="flex items-center gap-2 text-sm text-muted"><Spinner />{$t("sharing.share.loading")}</div>
  {:else if listing}
    <SendSteps
      {form}
      {listing}
      studentsHref={courseHref(courseId)}
      blocked={loading || listing.unconfirmedAgent > 0}
      partialHint={$t("gradebook.sheetUse.send.partialHint")}
      onReload={reload}
      onSelectGraded={() => listing && (form.selected = gradedKeys(listing))}
      onSend={send}
      onRevoke={(id) => revoke(id)}
      onRevokeAll={() => revoke(null)}
    >
      {#snippet options()}
        <ShareOptions
          examOptions={false}
          running={form.running}
          sendsPdf={form.sendsPdf}
          sendsMessage={form.sendsMessage}
          blockedCount={form.blockedCount}
          factorMuted={form.factorMuted}
          chosenCount={form.chosen.length}
          bind:factor={form.factor}
          bind:includeCode={form.includeCode}
          bind:expiry={() => form.expiry, (v) => (form.expiryChoice = v)}
          keptRange={form.keptRange}
        />
      {/snippet}
    </SendSteps>
  {/if}
</div>
