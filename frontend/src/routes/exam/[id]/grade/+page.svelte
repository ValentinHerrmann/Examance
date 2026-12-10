<script lang="ts">
  import { moduleEnabled } from "#lib/modules/modules";
  // The grade step (issue #236): the full review per student (`submissionId` or `view=full`), an exercise pass (`exercise`), else the landing that opens the MC tab while MC items are open and "By exercise" otherwise.
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import { summarizeMcCheck } from "#lib/grading/mcVerification";
  import { useCheckStats } from "#lib/grading/checkStats.svelte";
  import { gradingStartHref, mcCheckHref } from "#lib/utils/links";
  import { t } from "#lib/i18n";
  import { Spinner } from "#lib/components/ui";
  import GradingSession from "#lib/components/grading/GradingSession.svelte";
  import ExercisePass from "#lib/components/grading/ExercisePass.svelte";

  const check = useCheckStats();
  let examId = $derived(page.params.id || "");
  let params = $derived(page.url.searchParams);
  let exerciseId = $derived(params.get("exercise") ?? "");
  let full = $derived(params.has("submissionId") || params.has("view"));
  let landing = $derived(!exerciseId && !full);

  $effect.pre(() => {
    const stats = check.stats;
    const failed = check.errorMsg;
    if (!landing || (!stats && !failed)) return;
    untrack(() => {
      const s = stats ? summarizeMcCheck(stats.items, stats.agentItems) : null;
      const mcOpen = !!s && s.open - s.agentOpen > 0 && moduleEnabled("omr");
      // Without on-screen grading (issue #219) the MC check is the only tab.
      const mcFirst = mcOpen || !moduleEnabled("onscreen_grading");
      void goto(mcFirst ? mcCheckHref(examId) : gradingStartHref(examId), { replaceState: true });
    });
  });
</script>

{#if exerciseId}
  <!-- A new pass (another exercise, part or mode) starts fresh. -->
  {#key page.url.search}
    <ExercisePass {examId} {exerciseId} byPart={params.get("whole") !== "1"} partKey={params.get("part") ?? ""} kind={params.get("objections") === "1" ? "objections" : "grade"} start={params.get("start") ?? ""} ungraded={params.get("ungraded") === "1"} />
  {/key}
{:else if full}
  <GradingSession {examId} ungraded={params.get("ungraded") === "1"} />
{:else}
  <div class="p-8 text-center text-sm text-muted"><Spinner class="mr-2" />{$t("scanning.verify.loading")}</div>
{/if}
