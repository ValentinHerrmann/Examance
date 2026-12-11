<script lang="ts">
  import type { ExamHeaderChange } from "#lib/exam/examHeaderDiff";
  import { t } from "#lib/i18n";

  /** The title, header and layout fields an exam proposal changes (issue #251); without listed fields only order, groups or the logo differ. */
  interface Props {
    changes: ExamHeaderChange[];
    fromLabel: string;
    toLabel: string;
  }

  let { changes, fromLabel, toLabel }: Props = $props();
</script>

{#if changes.length === 0}
  <p class="m-0 text-sm text-muted">{$t("examSharing.proposals.headerStructure")}</p>
{:else}
  <ul class="m-0 flex list-none flex-col gap-1 p-0 text-sm">
    {#each changes as c (c.labelKey)}
      <li class="min-w-0 break-words text-content">
        <span class="font-semibold">{$t(c.labelKey)}</span>
        {#if c.from !== undefined || c.to !== undefined}
          <span class="text-muted">{$t("examSharing.proposals.changeValues", { fromLabel, from: c.from || "–", toLabel, to: c.to || "–" })}</span>
        {/if}
      </li>
    {/each}
  </ul>
{/if}
