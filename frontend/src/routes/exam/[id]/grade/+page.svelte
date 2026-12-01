<script lang="ts">
  // The grade step (issue #236): the start page, the full review per student (`submissionId` or `view=full`), or an exercise pass (`exercise`).
  import { page } from "$app/state";
  import GradingSession from "#lib/components/grading/GradingSession.svelte";
  import GradingStart from "#lib/components/grading/GradingStart.svelte";
  import ExercisePass from "#lib/components/grading/ExercisePass.svelte";

  let examId = $derived(page.params.id || "");
  let params = $derived(page.url.searchParams);
  let exerciseId = $derived(params.get("exercise") ?? "");
  let full = $derived(params.has("submissionId") || params.has("view"));
</script>

{#if exerciseId}
  <!-- A new pass (another exercise, part or mode) starts fresh. -->
  {#key page.url.search}
    <ExercisePass {examId} {exerciseId} byPart={params.get("parts") === "1"} partKey={params.get("part") ?? ""} kind={params.get("objections") === "1" ? "objections" : "grade"} start={params.get("start") ?? ""} />
  {/key}
{:else if full}
  <GradingSession {examId} />
{:else}
  <GradingStart {examId} />
{/if}
