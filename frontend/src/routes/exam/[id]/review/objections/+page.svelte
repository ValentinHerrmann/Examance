<script lang="ts">
  // Review tab "Objections" (issue #226): every objection of the exam, open and answered (docs/dev/grading_review.md); scanned exams also get the objection passes by exercise (issue #236).
  import { page } from "$app/state";
  import { t } from "#lib/i18n";
  import { PageShell } from "#lib/components/ui";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import ReviewOverview from "#lib/components/sharing/ReviewOverview.svelte";
  import ObjectionPasses from "#lib/components/sharing/ObjectionPasses.svelte";

  let examId = $derived(page.params.id || "");
</script>

<PageShell width="fluid">
  <ExamPageHeader {examId} step="review" title={$t("review.overview.title")} hint={$t("review.overview.intro")} taskOpen={false} helpTopic="stats" />
  {#if examId}
    <ObjectionPasses {examId} />
    <ReviewOverview {examId} />
  {/if}
</PageShell>
