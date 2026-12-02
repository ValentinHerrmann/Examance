<script lang="ts">
  // Leaf: subscribes to gradingStore directly (scoped exception, see #lib/grading/gradingStore.ts). The shown student's AI reason in a pass, on its own line under the header row so it wraps instead of being cut (issue #236).
  import { gradingStore } from "#lib/grading/gradingStore";
  import { isAgentPartConfirmed, isAgentSuggestion } from "#lib/grading/agentSuggestions";
  import { t } from "#lib/i18n";
  import { faCheck, faRobot } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";

  interface Props {
    exerciseId: string;
    /** A part pass shows that part's confirmation (issue #237). */
    part?: { key: string };
  }

  let { exerciseId, part }: Props = $props();

  let meta = $derived($gradingStore.mcState[exerciseId]?.omrMeta);
  let suggestion = $derived(isAgentSuggestion(meta) ? meta : undefined);
</script>

{#if suggestion}
  <div class="flex shrink-0 items-start gap-1.5 border-b border-line bg-surface-sunken px-3 py-1 text-sm text-content">
    <Icon icon={faRobot} class="mt-0.5 shrink-0 text-muted" />
    <span class="min-w-0 break-words">{suggestion.agentNote ? $t("grading.agent.note", { note: suggestion.agentNote }) : $t("scanning.check.ai.noNote")}</span>
    {#if part ? isAgentPartConfirmed(suggestion, part.key) : suggestion.reviewedAt}
      <span class="inline-flex shrink-0 items-center gap-1 text-xs text-success-fg"><Icon icon={faCheck} />{$t("grading.agent.confirmed")}</span>
    {/if}
  </div>
{/if}
