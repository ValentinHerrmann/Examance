<script lang="ts">
  import { t } from "#lib/i18n";
  import { isLayerUnchecked } from "#lib/db/agentWritten";
  import type { SubmissionRecord } from "#lib/db/schema";
  import { gradingStore } from "#lib/grading/gradingStore";
  import { fmt } from "#lib/utils/format";
  import { Alert, Button } from "#lib/components/ui";

  /** Shown while an AI agent was the last to write the sheet's marks: the teacher looks through them and confirms, which saves the layer as theirs; any other saved change does the same. */
  interface Props {
    sub: SubmissionRecord | undefined;
    onConfirm: () => void;
  }

  let { sub, onConfirm }: Props = $props();

  // Only a sheet whose marks are on screen can be confirmed; a save before that leaves the layer alone.
  let loaded = $derived(!!sub && $gradingStore.strokesSubmissionId === sub.id);
</script>

{#if sub && isLayerUnchecked(sub)}
  <Alert severity="warning" class="m-3 shrink-0">
    {$t("grading.agent.layerNotice", { date: $fmt.dateTime(sub.annotationAgentAt ?? "") })}
    {#snippet actions()}
      <Button variant="outlined" severity="warning" size="sm" disabled={!loaded} onClick={onConfirm}>{$t("grading.agent.layerConfirm")}</Button>
    {/snippet}
  </Alert>
{/if}
