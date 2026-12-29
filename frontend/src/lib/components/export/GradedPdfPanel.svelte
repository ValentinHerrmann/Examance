<script lang="ts">
  import { onDestroy } from "svelte";
  import { faArrowsRotate, faCopy, faFile } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Alert, Button, OptionTile, actionIcons } from "#lib/components/ui";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import { renderCombinedGradedPdf } from "#lib/export/examExport";
  import { examFileName, FILE_KIND, type ExamFileFields } from "#lib/export/fileName";
  import { loadReviewPrint } from "#lib/export/reviewPrintPrefs";
  import { pdfBytesToUrl } from "#lib/latex/pdfPreview";
  import { errorText } from "#lib/utils/errorText";
  import ExportProgressBar from "./ExportProgressBar.svelte";
  import PdfPane from "./PdfPane.svelte";
  import ReviewPrintOptions from "./ReviewPrintOptions.svelte";

  /** All graded papers of one exam as one print PDF (issue #212); one instance per exam (`{#key}`). */
  interface Props {
    examId: string;
    fileExam: ExamFileFields;
    hasReviews: boolean | null;
  }

  let { examId, fileExam, hasReviews }: Props = $props();

  let url = $state<string | null>(null);
  let pages = $state(0);
  let busy = $state(false);
  let fraction = $state<number | null>(null);
  let error = $state("");
  let warnings = $state<string[]>([]);
  let none = $state(false);
  const titleId = $props.id();
  let duplex = $state(true);
  let review = $state(loadReviewPrint("export"));
  // The settings the file was built with: a file made with other ones is never offered as the current one.
  let builtWith = $state("");
  let settings = $derived(JSON.stringify([duplex, review]));
  let outdated = $derived(url !== null && builtWith !== settings);
  let current = $derived(outdated ? null : url);

  function revoke() {
    if (url) URL.revokeObjectURL(url);
    url = null;
  }
  onDestroy(revoke);

  /** On demand only: it decrypts and renders every scan. */
  async function create() {
    const used = settings;
    busy = true;
    error = "";
    warnings = [];
    none = false;
    fraction = null;
    try {
      const res = await renderCombinedGradedPdf(examId, { duplex, reviewPrint: review, progress: (d, total) => (fraction = total ? d / total : null) });
      revoke();
      url = res.pdf ? pdfBytesToUrl(res.pdf) : null;
      builtWith = used;
      pages = res.pageCount;
      none = !res.pdf;
      warnings = res.warnings;
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
</script>

<section class="flex min-w-0 flex-col gap-3">
  <div class="flex min-w-0 items-center gap-2">
    <h3 id={titleId} class="m-0 min-w-0 text-base font-semibold text-content">{$t("exam.archive.gradedTitle")}</h3>
    <InfoTip text={$t("exam.archive.gradedIntro")} />
  </div>
  <details class="min-w-0 text-sm">
    <summary class="cursor-pointer py-1 pointer-coarse:min-h-11 pointer-coarse:py-3">
      {$t("exam.archive.printOptions")} <span class="text-muted">({duplex ? $t("exam.archive.gradedDuplex") : $t("exam.archive.gradedSimplex")})</span>
    </summary>
    <div class="mt-2 flex flex-col gap-3">
      <!-- Two cases with a word each, as tiles (issue #228). -->
      <div class="@container" role="radiogroup" aria-label={$t("exam.archive.printOptions")}>
        <div class="grid grid-cols-1 gap-2 @sm:grid-cols-2">
          <OptionTile compact name="graded-sides" value="simplex" checked={!duplex} disabled={busy} icon={faFile} title={$t("exam.archive.gradedSimplex")} text={$t("exam.archive.gradedSimplexText")} onchange={() => (duplex = false)} />
          <OptionTile compact name="graded-sides" value="duplex" checked={duplex} disabled={busy} icon={faCopy} title={$t("exam.archive.gradedDuplex")} text={$t("exam.archive.gradedDuplexText")} onchange={() => (duplex = true)} />
        </div>
      </div>
      <ReviewPrintOptions bind:options={review} scope="export" {hasReviews} disabled={busy} attachUnavailable={$t("export.review.options.attachCombined")} />
    </div>
  </details>
  <div class="flex flex-wrap items-center gap-2">
    <Button variant="outlined" severity="secondary" icon={faArrowsRotate} loading={busy} aria-describedby={titleId} onClick={create}>
      {url ? $t("exam.archive.pdfRecreate") : $t("exam.archive.pdfCreate")}
    </Button>
    {#if current}
      <Button variant="outlined" icon={actionIcons.download} href={current} download={examFileName(fileExam, [FILE_KIND.gradedAll], "pdf")} aria-describedby={titleId}>{$t("exam.archive.pdfDownload")}</Button>
      <span class="text-sm text-muted">{$t("exam.archive.gradedPages", { count: pages })}</span>
    {/if}
  </div>
  {#if error}<Alert severity="danger">{error}</Alert>{/if}
  {#if busy}<ExportProgressBar step={$t("exam.archive.gradedBusy")} {fraction} />{/if}
  {#if outdated && !busy}<Alert severity="warning">{$t("exam.archive.gradedOutdated")}</Alert>{/if}
  {#if none}<p class="m-0 text-sm text-muted" role="status">{$t("exam.archive.gradedNone")}</p>{/if}
  {#if current && !busy}<PdfPane url={current} />{/if}
  {#if warnings.length}
    <Alert severity="warning" title={$t("export.dialog.doneWithWarnings")}>
      <ul class="list-disc pl-5">{#each warnings as w}<li>{w}</li>{/each}</ul>
    </Alert>
  {/if}
</section>
