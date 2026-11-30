<script lang="ts">
  import type { AgentSuggestionItem } from "#lib/grading/agentSuggestions";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { gradeHref } from "#lib/utils/links";
  import { faCheck, faCircle, faRobot, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { Badge, CrossLink, Icon } from "#lib/components/ui";

  interface Props {
    examId: string;
    /** Open first, then confirmed (`collectAgentSuggestions`). */
    items: AgentSuggestionItem[];
    class?: string;
  }

  let { examId, items, class: className = "" }: Props = $props();

  let openCount = $derived(items.filter((i) => !i.reviewedAt).length);
</script>

<!-- AI suggestions are confirmed one by one on the grade page (GDPR Art. 22, issue #361); this list never confirms. -->
<section class="min-w-0 overflow-hidden rounded-md border border-line bg-surface-raised {className}" aria-labelledby="agent-queue-title">
  <div class="flex flex-wrap items-center gap-2 border-b border-line px-4 py-3">
    <Icon icon={faRobot} class="text-muted" />
    <h2 id="agent-queue-title" class="text-sm font-semibold text-content">{$t("scanning.verify.agentQueue.title")}</h2>
    <Badge size="xs" severity={openCount > 0 ? "warning" : "success"}>{$t("scanning.verify.agentQueue.open")}: {openCount}</Badge>
  </div>
  <div class="p-4">
    <p class="mb-3 text-xs text-muted">{$t("scanning.verify.agentQueue.hint")}</p>
    <div class="divide-y divide-line">
      {#each items as item (`${item.submissionId}:${item.exerciseId}`)}
        <div class="flex min-w-0 flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
          <div class="flex min-w-0 flex-wrap items-center gap-2">
            {#if item.reviewedAt}
              <span class="text-sm leading-none text-success-fg" role="img" title={$t("scanning.verify.agentQueue.confirmed")} aria-label={$t("scanning.verify.agentQueue.confirmed")}><Icon icon={faCheck} /></span>
            {:else}
              <span class="text-sm leading-none text-muted" role="img" title={$t("scanning.verify.agentQueue.open")} aria-label={$t("scanning.verify.agentQueue.open")}><Icon icon={faCircle} class="text-xs" /></span>
            {/if}
            <span class="text-xs font-medium text-content">{item.studentLabel}</span>
            <span class="text-xs text-muted">•</span>
            <span class="text-xs text-content">{item.exerciseLabel}</span>
            <Badge size="xs" class="font-mono">
              {item.score === undefined ? $t("scanning.verify.agentQueue.partial") : $t("scanning.verify.agentQueue.points", { points: $fmt.number(item.score) })}
            </Badge>
            {#if item.onMc}
              <span class="inline-flex items-center gap-1 text-xs text-warning-fg"><Icon icon={faTriangleExclamation} />{$t("scanning.verify.agentQueue.onMc")}</span>
            {/if}
          </div>
          <CrossLink href={gradeHref(examId, { submissionId: item.submissionId, exerciseId: item.exerciseId })} class="shrink-0 text-xs">{$t("scanning.verify.agentQueue.review")}</CrossLink>
        </div>
        {#if item.note}
          <p class="-mt-1 pb-2 pl-6 text-xs text-muted">{$t("grading.agent.note", { note: item.note })}</p>
        {/if}
      {/each}
    </div>
  </div>
</section>
