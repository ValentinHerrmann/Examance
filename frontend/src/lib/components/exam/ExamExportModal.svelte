<script lang="ts">
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { t } from "#lib/i18n";
  import { Alert } from "#lib/components/ui";
  import ExportOptionsModal, { type ExportOption } from "#lib/components/export/ExportOptionsModal.svelte";
  import { loadExamEncrypted, loadExamExercisesEncrypted } from "#lib/db/dbEncryption";
  import type { ExamVersion } from "#lib/db/schema";
  import { examHasWithheldCode } from "#lib/exam/examDocument";
  import { runExamsExport } from "#lib/export/examExport";
  import { examFileBase, type ExamFileFields } from "#lib/export/fileName";
  import { examHasReviews } from "#lib/sharing/reviewService";
  import { examExportOptions } from "#lib/export/examExportOptions";
  import { moduleOn } from "#lib/modules/modules";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { archiveHref } from "#lib/utils/links";

  interface Props {
    /** One exam, or several exported together (one ZIP with a folder per exam, issue #261). */
    exams: (ExamFileFields & { id: string; title: string })[];
    onClose: () => void;
  }

  let { exams, onClose }: Props = $props();

  // Null until known: ExportOptionsModal reads its options once, when it mounts.
  let withheld: boolean | null = $state(null);
  let hasReviews: boolean | null = $state(null);
  // A single exam offers its versions as tiles, so a retake can be exported on its own (#405).
  let versions = $state.raw<ExamVersion[]>([]);

  onMount(async () => {
    try {
      await awaitSessionReady();
      const key = get(sessionStore).sessionKey;
      const lists = await Promise.all(exams.map((exam) => loadExamExercisesEncrypted(exam.id, key)));
      withheld = lists.some((list) => examHasWithheldCode(list));
      // Without its versions the export simply has no tiles; a failed read never touches `withheld`.
      if (exams.length === 1) versions = (await loadExamEncrypted(exams[0].id, key).catch(() => null))?.versions ?? [];
      const found = await Promise.all(exams.map((exam) => examHasReviews(exam.id)));
      hasReviews = found.includes(null) ? null : found.includes(true);
    } catch {
      withheld = false;
    }
  });

  let options: ExportOption[] = $derived(examExportOptions(!!withheld, $t, versions, $moduleOn("scans")));
</script>

{#if withheld !== null}
  <ExportOptionsModal
    title={$t("export.exam.title")}
    {options}
    withReview
    {hasReviews}
    run={(selected, progress, reviewPrint) => runExamsExport(exams, selected, progress, reviewPrint)}
    backup={{ examIds: exams.map((exam) => exam.id), name: exams.length === 1 ? examFileBase(exams[0]) : "exams" }}
    {onClose}
  >
    {#snippet notice()}
      {#if exams.length === 1}
        <Alert severity="info" class="mb-4">
          {$t("exam.overview.backupHint")}
          <a href={archiveHref(exams[0].id)} onclick={onClose}>{$t("exam.overview.backupArchiveLink")}</a>
        </Alert>
      {:else}
        <Alert severity="info" class="mb-4">{$t("export.exam.manyHint", { count: exams.length })}</Alert>
      {/if}
      <Alert severity="warning" class="mb-4">{$t("export.exam.notice")}</Alert>
    {/snippet}
  </ExportOptionsModal>
{/if}
