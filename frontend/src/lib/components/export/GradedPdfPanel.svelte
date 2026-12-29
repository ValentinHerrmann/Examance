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

<section class="flex min-h-0 min-w-0 flex-col gap-3 rounded-xl bg-surface-raised p-4 shadow-sm">
  <header class="flex min-h-9 flex-wrap items-center justify-between gap-2">
    <div class="flex min-w-0 items-center gap-2">
      <h2 class="m-0 truncate text-base font-semibold text-content">{$t("exam.archive.gradedTitle")}</h2>
      <InfoTip text={$t("exam.archive.gradedIntro")} />
    </div>
    <div class="flex flex-wrap items-center gap-2">
      <Button size="sm" iconOnly icon={actionIcons.download} href={current || "#"} disabled={!current} download={examFileName(fileExam, [FILE_KIND.gradedAll], "pdf")} ariaLabel={$t("exam.archive.gradedDownload")} title={$t("exam.archive.gradedDownload")} />
      <Button
        size="sm"
        variant={current ? "outlined" : "solid"}
        severity={current ? "secondary" : "primary"}
        iconOnly
        icon={faArrowsRotate}
        loading={busy}
        disabled={busy}
        ariaLabel={url ? $t("exam.archive.gradedRecreate") : $t("exam.archive.gradedCreate")}
        title={url ? $t("exam.archive.gradedRecreate") : $t("exam.archive.gradedCreate")}
        onClick={create}
      />
    </div>
  </header>
  <div class="flex min-h-8 flex-wrap items-center gap-2 text-sm">
    <!-- Two cases with a word each, as tiles (issue #228). -->
    <div class="@container w-full" role="radiogroup" aria-label={$t("exam.archive.gradedTitle")}>
      <div class="grid grid-cols-1 gap-2 @sm:grid-cols-2">
        <OptionTile compact name="graded-sides" value="simplex" checked={!duplex} disabled={busy} icon={faFile} title={$t("exam.archive.gradedSimplex")} text={$t("exam.archive.gradedSimplexText")} onchange={() => (duplex = false)} />
        <OptionTile compact name="graded-sides" value="duplex" checked={duplex} disabled={busy} icon={faCopy} title={$t("exam.archive.gradedDuplex")} text={$t("exam.archive.gradedDuplexText")} onchange={() => (duplex = true)} />
      </div>
    </div>
    <div class="w-full"><ReviewPrintOptions bind:options={review} scope="export" {hasReviews} disabled={busy} attachUnavailable={$t("export.review.options.attachCombined")} /></div>
    {#if current}<span class="text-xs text-muted">{$t("exam.archive.gradedPages", { count: pages })}</span>{/if}
  </div>
  <div class="flex min-h-0 flex-1 flex-col gap-3">
    {#if error}<Alert severity="danger">{error}</Alert>{/if}
    {#if busy}<ExportProgressBar step={$t("exam.archive.gradedBusy")} {fraction} />{/if}
    {#if outdated && !busy}
      <Alert severity="warning">{$t("exam.archive.gradedOutdated")}</Alert>
    {:else if !url && !busy && !none}
      <!-- Before the first run the pane itself offers the labelled button. -->
      <div class="flex flex-col items-center justify-center gap-3 rounded-md border border-dashed border-line-strong p-6 text-center text-sm text-muted">
        {$t("exam.archive.gradedEmpty")}
        <Button size="sm" icon={faArrowsRotate} onClick={create}>{$t("exam.archive.gradedCreate")}</Button>
      </div>
    {:else}
      <PdfPane {busy} busyText={$t("exam.archive.gradedBusy")} url={current} empty={none ? $t("exam.archive.gradedNone") : ""} />
    {/if}
    {#if warnings.length}
      <Alert severity="warning" title={$t("export.dialog.doneWithWarnings")}>
        <ul class="list-disc pl-5">{#each warnings as w}<li>{w}</li>{/each}</ul>
      </Alert>
    {/if}
  </div>
</section>
