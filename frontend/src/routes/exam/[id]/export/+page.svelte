<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  // The Archive tab of Results (issue #212): the raw export as ZIP first, the single PDFs beside it.
  import { page } from "$app/state";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import type { ExamFileFields } from "#lib/export/fileName";
  import { untrack } from "svelte";
  import { browser } from "$app/env";
  import { get } from "svelte/store";
  import { t } from "#lib/i18n";
  import { moduleOn } from "#lib/modules/modules";
  import { Alert, Card, PageShell } from "#lib/components/ui";
  import GradedPdfPanel from "#lib/components/export/GradedPdfPanel.svelte";
  import SummarySheetPanel from "#lib/components/export/SummarySheetPanel.svelte";
  import ZipExportPanel from "#lib/components/export/ZipExportPanel.svelte";
  import { loadExamEncrypted, loadExamExercisesEncrypted } from "#lib/db/dbEncryption";
  import type { ExamVersion } from "#lib/db/schema";
  import { examHasWithheldCode } from "#lib/exam/examDocument";
  import { examHasReviews } from "#lib/sharing/reviewService";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { createLoadGuard } from "#lib/utils/loadGuard";

  let examId = $derived(page.params.id || "");
  let fileExam = $state.raw<ExamFileFields>({});
  let versions = $state.raw<ExamVersion[]>([]);
  let withheld = $state(false);
  // Whether the exam has objections: the review print choice shows only then.
  let hasReviews = $state<boolean | null>(null);
  let ready = $state(false);
  let loadError = $state("");
  const loadGuard = createLoadGuard();

  async function load(id: string) {
    const isStale = loadGuard.begin();
    ready = false;
    loadError = "";
    await awaitSessionReady();
    const key = get(sessionStore).sessionKey;
    if (!key || isStale()) return;
    try {
      const exam = await loadExamEncrypted(id, key);
      const exercises = await loadExamExercisesEncrypted(id, key);
      const reviews = await examHasReviews(id);
      if (isStale()) return;
      fileExam = exam ?? {};
      versions = exam?.versions ?? [];
      withheld = examHasWithheldCode(exercises);
      hasReviews = reviews;
      ready = true;
    } catch (err) {
      if (!isStale()) loadError = errorText(err);
    }
  }

  $effect.pre(() => {
    const id = examId;
    if (browser && id && $sessionStore.sessionKey) untrack(() => void load(id));
  });
</script>

<PageShell width="fluid">
  <ExamPageHeader {examId} step="export" title={$t("exam.archive.title")} hint={$t("exam.archive.intro")} helpTopic="stats" />

  {#if loadError}
    <Alert severity="danger">{loadError}</Alert>
  {:else if !ready}
    <div class="text-muted">{$t("exam.page.loading")}</div>
  {:else}
    {#key examId}
      <div class="grid min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(22rem,34rem)]">
        <ZipExportPanel {examId} {fileExam} {versions} {withheld} {hasReviews} />
        <Card title={$t("exam.archive.singleTitle")}>
          <div class="flex min-w-0 flex-col gap-4">
            <SummarySheetPanel {examId} {fileExam} />
            <!-- Graded papers are built from the scans (issue #219). -->
            {#if $moduleOn("scans")}
              <div class="border-t border-line pt-4"><GradedPdfPanel {examId} {fileExam} {hasReviews} /></div>
            {/if}
          </div>
        </Card>
      </div>
    {/key}
  {/if}
</PageShell>
