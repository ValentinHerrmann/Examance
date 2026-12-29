<script lang="ts">
  import { onDestroy } from "svelte";
  import { faArrowsRotate } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, actionIcons } from "#lib/components/ui";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import { renderExamSummaryPdf } from "#lib/export/examExport";
  import { examFileName, FILE_KIND, type ExamFileFields } from "#lib/export/fileName";
  import { pdfBytesToUrl } from "#lib/latex/pdfPreview";
  import { errorText } from "#lib/utils/errorText";
  import ExportProgressBar from "./ExportProgressBar.svelte";
  import PdfPane from "./PdfPane.svelte";

  /** The results overview sheet of one exam as a PDF, created on request only; one instance per exam. */
  let { examId, fileExam }: { examId: string; fileExam: ExamFileFields } = $props();

  const titleId = $props.id();
  let url = $state<string | null>(null);
  let busy = $state(false);
  let error = $state("");

  function revoke() {
    if (url) URL.revokeObjectURL(url);
    url = null;
  }
  onDestroy(revoke);

  async function create() {
    busy = true;
    error = "";
    try {
      const bytes = await renderExamSummaryPdf(examId);
      revoke();
      url = pdfBytesToUrl(bytes);
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
</script>

<section class="flex min-w-0 flex-col gap-3">
  <div class="flex min-w-0 items-center gap-2">
    <h3 id={titleId} class="m-0 min-w-0 text-base font-semibold text-content">{$t("exam.archive.sheetTitle")}</h3>
    <InfoTip text={$t("exam.archive.sheetIntro")} />
  </div>
  <div class="flex flex-wrap items-center gap-2">
    <Button variant="outlined" severity="secondary" icon={faArrowsRotate} loading={busy} aria-describedby={titleId} onClick={create}>
      {url ? $t("exam.archive.pdfRecreate") : $t("exam.archive.pdfCreate")}
    </Button>
    {#if url}
      <Button variant="outlined" icon={actionIcons.download} href={url} download={examFileName(fileExam, [FILE_KIND.summary], "pdf")} aria-describedby={titleId}>{$t("exam.archive.pdfDownload")}</Button>
    {/if}
  </div>
  {#if error}<Alert severity="danger">{error}</Alert>{/if}
  {#if busy}<ExportProgressBar step={$t("exam.archive.sheetBusy")} fraction={null} />{/if}
  {#if url}<PdfPane {url} />{/if}
</section>
