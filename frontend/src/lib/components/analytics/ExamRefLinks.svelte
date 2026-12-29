<script lang="ts">
  import { CrossLink } from "#lib/components/ui";
  import { t } from "#lib/i18n";
  import { examHref } from "#lib/utils/links";
  import type { ExamRef } from "#lib/analytics/analyticsTypes";

  /** The exams of an analytics row; a deleted exam stays as plain text. */
  let { exams }: { exams: ExamRef[] } = $props();
</script>

<ul class="m-0 flex min-w-0 list-none flex-col items-start p-0">
  {#each exams as exam (exam.id)}
    <li class="flex max-w-64 min-w-0">
      {#if exam.deleted}
        <span class="min-w-0 text-muted">{exam.title} ({$t("stats.analyticsPage.deletedExamBadge")})</span>
      {:else}
        <CrossLink href={examHref(exam.id)} class="pointer-coarse:min-h-11">{exam.title}</CrossLink>
      {/if}
    </li>
  {/each}
</ul>
