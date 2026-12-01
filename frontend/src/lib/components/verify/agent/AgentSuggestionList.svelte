<script lang="ts">
  import type { AgentSuggestionItem } from "#lib/grading/agentSuggestions";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { aiCheckHref } from "#lib/utils/links";
  import { faCheck, faCircle, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { Badge, Button, FilterPills, Icon } from "#lib/components/ui";

  /** The AI tab's list (issue #368): suggestions grouped by exercise, filtered by state; each row opens its review in the grading workspace, never confirms here (GDPR Art. 22, issue #361). */
  interface Props {
    examId: string;
    /** Open first, then confirmed (`collectAgentSuggestions`). */
    items: AgentSuggestionItem[];
    class?: string;
  }

  let { examId, items, class: className = "" }: Props = $props();

  let filter = $state("open");
  let shown = $derived(items.filter((i) => filter === "ALL" || (filter === "open") === !i.reviewedAt));
  let openCount = $derived(items.filter((i) => !i.reviewedAt).length);

  // Grouped by exercise in the order the items come: one section per exercise with its own open count.
  let groups = $derived.by(() => {
    const map = new Map<string, { label: string; items: AgentSuggestionItem[]; open: number }>();
    for (const item of shown) {
      const group = map.get(item.exerciseId) ?? { label: item.exerciseLabel, items: [], open: 0 };
      group.items.push(item);
      if (!item.reviewedAt) group.open += 1;
      map.set(item.exerciseId, group);
    }
    return [...map.entries()];
  });

  const href = (item: AgentSuggestionItem) => aiCheckHref(examId, { submissionId: item.submissionId, exerciseId: item.exerciseId });
</script>

<section class="min-w-0 {className}" aria-label={$t("scanning.check.ai.listTitle")}>
  <div class="mb-3">
    <FilterPills
      layout="wrap"
      selected={filter}
      allLabel={$t("scanning.check.ai.filterAll", { count: items.length })}
      options={[
        { value: "open", label: $t("scanning.verify.agentQueue.open"), count: openCount },
        { value: "confirmed", label: $t("scanning.verify.agentQueue.confirmed"), count: items.length - openCount },
      ]}
      onSelect={(value) => (filter = value)}
    />
  </div>

  {#if groups.length === 0}
    <p class="text-sm text-muted">{filter === "open" ? $t("scanning.check.ai.noneOpen") : $t("scanning.check.ai.noneShown")}</p>
  {/if}

  <div class="flex flex-col gap-4">
    {#each groups as [exerciseId, group] (exerciseId)}
      <div class="min-w-0 overflow-hidden rounded-md border border-line bg-surface-raised">
        <div class="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2">
          <h3 class="m-0 text-sm font-semibold text-content">{group.label}</h3>
          <Badge size="xs" severity={group.open > 0 ? "warning" : "success"}>{$t("scanning.verify.agentQueue.open")}: {group.open}</Badge>
        </div>
        <div class="divide-y divide-line px-4">
          {#each group.items as item (item.submissionId)}
            <div class="flex min-w-0 flex-col gap-1 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
              <div class="flex min-w-0 flex-wrap items-center gap-2">
                {#if item.reviewedAt}
                  <span class="text-sm leading-none text-success-fg" role="img" title={$t("scanning.verify.agentQueue.confirmed")} aria-label={$t("scanning.verify.agentQueue.confirmed")}><Icon icon={faCheck} /></span>
                {:else}
                  <span class="text-sm leading-none text-muted" role="img" title={$t("scanning.verify.agentQueue.open")} aria-label={$t("scanning.verify.agentQueue.open")}><Icon icon={faCircle} class="text-xs" /></span>
                {/if}
                <span class="text-xs font-medium text-content">{item.studentLabel}</span>
                <Badge size="xs" class="font-mono">
                  {item.score === undefined ? $t("scanning.verify.agentQueue.partial") : $t("scanning.verify.agentQueue.points", { points: $fmt.number(item.score) })}
                </Badge>
                {#if item.onMc}
                  <span class="inline-flex items-center gap-1 text-xs text-warning-fg"><Icon icon={faTriangleExclamation} />{$t("scanning.verify.agentQueue.onMc")}</span>
                {/if}
              </div>
              <Button size="sm" variant="outlined" severity={item.reviewedAt ? "secondary" : "primary"} href={href(item)} class="shrink-0">
                {item.reviewedAt ? $t("scanning.check.ai.reopen") : $t("scanning.verify.agentQueue.review")}
              </Button>
            </div>
            {#if item.note}
              <p class="-mt-1 pb-2 pl-6 text-xs text-muted">{$t("grading.agent.note", { note: item.note })}</p>
            {/if}
          {/each}
        </div>
      </div>
    {/each}
  </div>
</section>
