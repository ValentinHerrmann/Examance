<script lang="ts">
  import { Alert } from "#lib/components/ui";
  import type { ExerciseRecord } from "#lib/db/schema";
  import { t } from "#lib/i18n";

  /** For an exam with exercises whose code was withheld (imported from another teacher's results-only archive): grading and statistics work, compiling doesn't, and a shared one is not visible to others. */
  interface Props {
    exercises: readonly Pick<ExerciseRecord, "codeWithheld" | "name">[];
    /** The exam is marked as shared. */
    shared?: boolean;
    class?: string;
  }

  let { exercises, shared = false, class: cls = "" }: Props = $props();
  let withheld = $derived(exercises.filter((ex) => ex.codeWithheld));
</script>

{#if withheld.length}
  <Alert severity="info" title={$t("exam.resultsOnly.badge")} class={cls}>{$t("exam.resultsOnly.noCompile")}</Alert>
  {#if shared}
    <Alert severity="warning" class={cls}>{$t("examSharing.notice.hiddenWithheld", { names: withheld.map((ex) => ex.name || "?").join(", ") })}</Alert>
  {/if}
{/if}
