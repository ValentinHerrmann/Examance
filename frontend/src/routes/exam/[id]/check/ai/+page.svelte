<script lang="ts">
  // The AI tab of "Check automatic results" (issue #368): the suggestions' list, or with `?submissionId&exerciseId` their review in the grading workspace, limited to the open suggestions.
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import { faArrowsRotate } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { aiCheckHref, mcCheckHref } from "#lib/utils/links";
  import { useCheckStats } from "#lib/grading/checkStats.svelte";
  import type { AgentSuggestionItem } from "#lib/grading/agentSuggestions";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import GradingSession, { type GradingScope } from "#lib/components/grading/GradingSession.svelte";
  import ReviewProgress from "#lib/components/verify/ReviewProgress.svelte";
  import AgentSuggestionList from "#lib/components/verify/agent/AgentSuggestionList.svelte";
  import AgentReviewBar from "#lib/components/verify/agent/AgentReviewBar.svelte";
  import { Alert, Button, EmptyState, PageShell, Spinner } from "#lib/components/ui";

  const check = useCheckStats();
  let examId = $derived(page.params.id || "");
  let submissionId = $derived(page.url.searchParams.get("submissionId") || "");
  let exerciseId = $derived(page.url.searchParams.get("exerciseId") || "");

  let items = $derived(check.stats?.agentItems ?? []);
  let confirmedCount = $derived(items.filter((i) => i.reviewedAt).length);

  /** The review walks the suggestions open when it starts, plus the one asked for (a confirmed one reopened); later loads must not change it under the teacher. */
  function scopeOf(all: AgentSuggestionItem[], subId: string, exId: string): GradingScope {
    const walked = all.filter((i) => !i.reviewedAt || (i.submissionId === subId && i.exerciseId === exId));
    const bySubmission = new Map<string, Set<string>>();
    for (const i of walked) bySubmission.set(i.submissionId, (bySubmission.get(i.submissionId) ?? new Set()).add(i.exerciseId));
    return {
      submissionIds: new Set(bySubmission.keys()),
      keep: (id) => (exercise) => bySubmission.get(id)?.has(exercise.id) ?? false,
      onDone: () => void goto(aiCheckHref(examId)),
    };
  }

  // Raw: built once per review; GradingSession reads it at mount.
  let scope = $state.raw<GradingScope | null>(null);
  let scopeFor = $state("");
  let session: ReturnType<typeof GradingSession> | undefined = $state();

  $effect.pre(() => {
    const key = submissionId ? `${examId}:${submissionId}:${exerciseId}` : "";
    const stats = check.stats;
    untrack(() => {
      if (!key) {
        scope = null;
        scopeFor = "";
      } else if (stats && key !== scopeFor) {
        scopeFor = key;
        scope = scopeOf(stats.agentItems, submissionId, exerciseId);
      }
    });
  });
</script>

{#if submissionId}
  {#if scope}
    {#key scopeFor}
      <GradingSession bind:this={session} {examId} {scope}>
        {#snippet banner({ exercises, position, total })}
          <AgentReviewBar {examId} {exercises} {position} {total} onConfirmNext={() => void session?.confirmAndNext()} />
        {/snippet}
      </GradingSession>
    {/key}
  {:else if check.errorMsg}
    <Alert severity="danger" class="m-3">{check.errorMsg}</Alert>
  {:else}
    <div class="p-12 text-center text-sm text-muted"><Spinner class="mr-2" />{$t("scanning.verify.loading")}</div>
  {/if}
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
