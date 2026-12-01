<script lang="ts">
  // The AI tab of "Check automatic results" (issue #368): the suggestions' list. Suggestions are reviewed in the exercise pass (issue #236); the old review link `?submissionId&exerciseId` only redirects there.
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import { faArrowsRotate } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { exercisePassHref, mcCheckHref } from "#lib/utils/links";
  import { useCheckStats } from "#lib/grading/checkStats.svelte";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import ReviewProgress from "#lib/components/verify/ReviewProgress.svelte";
  import AgentSuggestionList from "#lib/components/verify/agent/AgentSuggestionList.svelte";
  import { Alert, Button, EmptyState, PageShell, Spinner } from "#lib/components/ui";

  const check = useCheckStats();
  let examId = $derived(page.params.id || "");
  let submissionId = $derived(page.url.searchParams.get("submissionId") || "");
  let exerciseId = $derived(page.url.searchParams.get("exerciseId") || "");

  let items = $derived(check.stats?.agentItems ?? []);
  let confirmedCount = $derived(items.filter((i) => i.reviewedAt).length);

  $effect.pre(() => {
    const sub = submissionId;
    const ex = exerciseId;
    if (sub && ex) untrack(() => void goto(exercisePassHref(examId, ex, { start: sub }), { replaceState: true }));
  });
</script>

{#if submissionId && exerciseId}
  <div class="p-12 text-center text-sm text-muted"><Spinner class="mr-2" />{$t("scanning.verify.loading")}</div>
{:else}
  <PageShell width="fluid">
    <ExamPageHeader {examId} step="verify" title={$t("scanning.check.ai.heading")} hint={$t("scanning.check.ai.description")} helpTopic="agents">
      {#snippet actions()}
        <Button variant="outlined" severity="secondary" size="sm" icon={faArrowsRotate} onClick={() => void check.refresh()} disabled={check.loading}>
          {check.loading ? $t("scanning.verify.refreshing") : $t("scanning.verify.refresh")}
        </Button>
      {/snippet}
    </ExamPageHeader>

    {#if check.loading && !check.stats}
      <div class="p-8 text-center text-sm text-muted"><Spinner class="mr-2" />{$t("scanning.verify.loading")}</div>
    {:else if check.errorMsg}
      <Alert severity="danger" class="mb-6">{check.errorMsg}</Alert>
    {:else if items.length === 0}
      <EmptyState title={$t("scanning.check.ai.emptyTitle")} description={$t("scanning.check.ai.emptyDescription")}>
        {#snippet actions()}
          <Button variant="outlined" severity="secondary" href={mcCheckHref(examId)}>{$t("scanning.check.toMc")}</Button>
        {/snippet}
      </EmptyState>
    {:else}
      <ReviewProgress
        class="mb-6"
        heading={$t("scanning.check.ai.progressHeading")}
        overall={$t("scanning.overview.progressOverall", { reviewed: confirmedCount, total: items.length })}
        rows={[{ key: "ai", tone: "unsure", label: $t("scanning.verify.agentQueue.title"), reviewed: confirmedCount, total: items.length }]}
      />
      <p class="mb-4 text-sm text-muted">{$t("scanning.verify.agentQueue.hint")}</p>
      <AgentSuggestionList {examId} {items} />
    {/if}
  </PageShell>
{/if}
