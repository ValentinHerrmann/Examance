<script lang="ts">
  // The Archive tab of Results (issue #212): the overview results sheet and all graded papers as one print PDF, each with a preview, and the rest of an exam's raw export as checkboxes.
  import { page } from "$app/state";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import { examFileBase, examFileName, FILE_KIND, type ExamFileFields } from "#lib/export/fileName";
  import { onDestroy, untrack } from "svelte";
  import { browser } from "$app/env";
  import { get } from "svelte/store";
  import { faArrowsRotate, faCopy, faFile, faLock, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { moduleEnabled, moduleOn } from "#lib/modules/modules";
  import { Alert, Button, Icon, OptionTile, PageShell, Spinner, actionIcons } from "#lib/components/ui";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import PdfEmbedViewer from "#lib/components/PdfEmbedViewer.svelte";
  import ExportOptionList from "#lib/components/export/ExportOptionList.svelte";
  import ReviewPrintOptions from "#lib/components/export/ReviewPrintOptions.svelte";
  import ExportProgressBar from "#lib/components/export/ExportProgressBar.svelte";
  import BackupFields, { backupReady } from "#lib/components/export/BackupFields.svelte";
  import { exportBgprojArchive } from "#lib/services/archiveService";
  import { showArchiveReport } from "#lib/stores/archiveReport";
  import { loadExamEncrypted, loadExamExercisesEncrypted } from "#lib/db/dbEncryption";
  import type { ExamVersion } from "#lib/db/schema";
  import { examHasWithheldCode } from "#lib/exam/examDocument";
  import { renderCombinedGradedPdf, renderExamSummaryPdf, runExamExport } from "#lib/export/examExport";
  import { examExportOptions, hasExportPart } from "#lib/export/examExportOptions";
  import { loadReviewPrint } from "#lib/export/reviewPrintPrefs";
  import { runZipExport } from "#lib/export/runZipExport";
  import { examHasReviews } from "#lib/sharing/reviewService";
  import { pdfBytesToUrl } from "#lib/latex/pdfPreview";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";

  let examId = $derived(page.params.id || "");
  let fileExam = $state.raw<ExamFileFields>({});
  let withheld = $state(false);
  let ready = $state(false);
  let loadError = $state("");
  let sheetUrl = $state<string | null>(null);
  let sheetBusy = $state(false);
  let sheetError = $state("");
  let gradedUrl = $state<string | null>(null);
  let gradedPages = $state(0);
  let gradedBusy = $state(false);
  let gradedFraction = $state<number | null>(null);
  let gradedError = $state("");
  let gradedWarnings = $state<string[]>([]);
  let gradedNone = $state(false);
  let duplex = $state(true);
  // Whether the exam has objections, and the review print choice of the ZIP list and of the combined PDF (both remembered under the export scope).
  let hasReviews = $state<boolean | null>(null);
  let zipReview = $state(loadReviewPrint("export"));
  let gradedReview = $state(loadReviewPrint("export"));
  let checked = $state<Record<string, boolean>>({});
  let running = $state(false);
  let step = $state("");
  let fraction = $state<number | null>(null);
  let error = $state("");
  let warnings = $state<string[]>([]);
  let done = $state(false);

  let versions = $state.raw<ExamVersion[]>([]);
  let options = $derived(examExportOptions(withheld, $t, versions, $moduleOn("scans")));
  let selected = $derived(new Set(options.filter((o) => !o.disabled && checked[o.key]).map((o) => o.key)));
  // The re-importable, password-protected backup: its own file next to the ZIP.
  let backup = $state(false);
  let password = $state("");
  let passwordRepeat = $state("");
  let withoutCode = $state(false);
  // Scrolls only the list's own box, never `.app-main` (scrollIntoView would move the shell).
  const revealInList = (el: HTMLElement) => {
    const box = el.closest<HTMLElement>(".overflow-auto");
    const below = box ? el.getBoundingClientRect().bottom - box.getBoundingClientRect().bottom : 0;
    if (box && below > 0) box.scrollTop += below;
  };
  let canDownload = $derived((hasExportPart(selected) || backup) && (!backup || backupReady(password, passwordRepeat)));

  function revoke() {
    if (sheetUrl) URL.revokeObjectURL(sheetUrl);
    sheetUrl = null;
  }
  function revokeGraded() {
    if (gradedUrl) URL.revokeObjectURL(gradedUrl);
    gradedUrl = null;
  }
  onDestroy(() => {
    revoke();
    revokeGraded();
  });

  async function load(id: string) {
    await awaitSessionReady();
    const key = get(sessionStore).sessionKey;
    if (!key) return;
    try {
      const exam = await loadExamEncrypted(id, key);
      fileExam = exam ?? {};
      versions = exam?.versions ?? [];
      withheld = examHasWithheldCode(await loadExamExercisesEncrypted(id, key));
      checked = Object.fromEntries(examExportOptions(withheld, (k) => k, versions, moduleEnabled("scans")).map((o) => [o.key, !o.disabled]));
      hasReviews = await examHasReviews(id);
      ready = true;
    } catch (err) {
      loadError = err instanceof Error ? err.message : String(err);
      return;
    }
    await renderSheet(id);
  }

  async function renderSheet(id: string) {
    sheetBusy = true;
    sheetError = "";
    try {
      const bytes = await renderExamSummaryPdf(id);
      if (id !== examId) return;
      revoke();
      sheetUrl = pdfBytesToUrl(bytes);
    } catch (err) {
      sheetError = err instanceof Error ? err.message : String(err);
    } finally {
      sheetBusy = false;
    }
  }

  /** On demand only: it decrypts and renders every scan. */
  async function renderGraded() {
    const id = examId;
    gradedBusy = true;
    gradedError = "";
    gradedWarnings = [];
    gradedNone = false;
    gradedFraction = null;
    try {
      const res = await renderCombinedGradedPdf(id, { duplex, reviewPrint: gradedReview, progress: (d, total) => (gradedFraction = total ? d / total : null) });
      if (id !== examId) return;
      revokeGraded();
      gradedUrl = res.pdf ? pdfBytesToUrl(res.pdf) : null;
      gradedPages = res.pageCount;
      gradedNone = !res.pdf;
      gradedWarnings = res.warnings;
    } catch (err) {
      gradedError = err instanceof Error ? err.message : String(err);
    } finally {
      gradedBusy = false;
    }
  }

  async function download() {
    running = true;
    done = false;
    error = "";
    warnings = [];
    try {
      if (hasExportPart(selected)) {
        warnings = await runZipExport((sel, progress) => runExamExport(examId, sel, progress, zipReview), selected, (s, d, total) => {
          step = s;
          fraction = total ? Math.min(1, (d ?? 0) / total) : null;
        });
      }
      if (backup) {
        step = translate("export.backup.encrypting");
        fraction = null;
        const report = await exportBgprojArchive(password, { examIds: [examId], name: examFileBase(fileExam), includeExerciseCode: !withoutCode });
        password = passwordRepeat = "";
        await showArchiveReport(report);
      }
      done = true;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    } finally {
      running = false;
    }
  }

  $effect.pre(() => {
    const id = examId;
    if (browser && id && $sessionStore.sessionKey) untrack(() => void load(id));
  });
</script>

<!-- All three boxes share one structure (header row with the main action, one control row, then the body that fills the rest), so their contents start and end at the same height (issue #212). -->
{#snippet box(title: string, intro: string, action: import("svelte").Snippet, controls: import("svelte").Snippet, body: import("svelte").Snippet, cls = "")}
  <section class="flex min-h-0 min-w-0 flex-col gap-3 rounded-xl bg-surface-raised p-4 shadow-sm {cls}">
    <header class="flex min-h-9 flex-wrap items-center justify-between gap-2">
      <div class="flex min-w-0 items-center gap-2">
        <h2 class="m-0 truncate text-base font-semibold text-content">{title}</h2>
        {#if intro}<InfoTip text={intro} />{/if}
      </div>
      <div class="flex flex-wrap items-center gap-2">{@render action()}</div>
    </header>
    <div class="flex min-h-8 flex-wrap items-center gap-2 text-sm empty:hidden">{@render controls()}</div>
    <div class="flex min-h-0 flex-1 flex-col gap-3">{@render body()}</div>
  </section>
{/snippet}

{#snippet pdfPane(busy: boolean, busyText: string, url: string | null, empty: string)}
  <div class="flex-1 overflow-hidden rounded-md border border-line bg-surface-inset {busy || url ? 'min-h-72 lg:min-h-[28rem] 2xl:min-h-0' : 'min-h-24'}">
    {#if busy}
      <div class="flex h-full items-center justify-center gap-2 p-4 text-center text-sm text-muted"><Spinner />{busyText}</div>
    {:else if url}
      <PdfEmbedViewer src={url} />
    {:else if empty}
      <div class="flex h-full items-center justify-center p-4 text-center text-sm text-muted">{empty}</div>
    {/if}
  </div>
{/snippet}

{#snippet sheetAction()}
  <Button size="sm" iconOnly icon={actionIcons.download} href={sheetUrl || "#"} disabled={!sheetUrl} download={examFileName(fileExam, [FILE_KIND.summary], "pdf")} ariaLabel={$t("exam.archive.sheetDownload")} title={$t("exam.archive.sheetDownload")} />
  <Button size="sm" variant="outlined" severity="secondary" iconOnly icon={faArrowsRotate} loading={sheetBusy} disabled={sheetBusy} ariaLabel={$t("exam.archive.sheetRefresh")} title={$t("exam.archive.sheetRefresh")} onClick={() => renderSheet(examId)} />
{/snippet}
{#snippet sheetControls()}{/snippet}
{#snippet sheetBody()}
  {#if sheetError}<Alert severity="danger">{sheetError}</Alert>{/if}
  {@render pdfPane(sheetBusy, $t("exam.archive.sheetBusy"), sheetUrl, "")}
{/snippet}

{#snippet gradedAction()}
  <Button size="sm" iconOnly icon={actionIcons.download} href={gradedUrl || "#"} disabled={!gradedUrl} download={examFileName(fileExam, [FILE_KIND.gradedAll], "pdf")} ariaLabel={$t("exam.archive.gradedDownload")} title={$t("exam.archive.gradedDownload")} />
  <Button
    size="sm"
    variant={gradedUrl ? "outlined" : "solid"}
    severity={gradedUrl ? "secondary" : "primary"}
    iconOnly
    icon={faArrowsRotate}
    loading={gradedBusy}
    disabled={gradedBusy}
    ariaLabel={gradedUrl ? $t("exam.archive.gradedRecreate") : $t("exam.archive.gradedCreate")}
    title={gradedUrl ? $t("exam.archive.gradedRecreate") : $t("exam.archive.gradedCreate")}
    onClick={renderGraded}
  />
{/snippet}
{#snippet gradedControls()}
  <!-- Two cases with a word each, as tiles (issue #228). -->
  <div class="@container w-full" role="radiogroup" aria-label={$t("exam.archive.gradedTitle")}>
    <div class="grid grid-cols-1 gap-2 @sm:grid-cols-2">
      <OptionTile compact name="graded-sides" value="simplex" checked={!duplex} disabled={gradedBusy} icon={faFile} title={$t("exam.archive.gradedSimplex")} text={$t("exam.archive.gradedSimplexText")} onchange={() => (duplex = false)} />
      <OptionTile compact name="graded-sides" value="duplex" checked={duplex} disabled={gradedBusy} icon={faCopy} title={$t("exam.archive.gradedDuplex")} text={$t("exam.archive.gradedDuplexText")} onchange={() => (duplex = true)} />
    </div>
  </div>
  <div class="w-full"><ReviewPrintOptions bind:options={gradedReview} scope="export" {hasReviews} disabled={gradedBusy} attachUnavailable={$t("export.review.options.attachCombined")} /></div>
  {#if gradedUrl}<span class="text-xs text-muted">{$t("exam.archive.gradedPages", { count: gradedPages })}</span>{/if}
{/snippet}
{#snippet gradedBody()}
  {#if gradedError}<Alert severity="danger">{gradedError}</Alert>{/if}
  {#if gradedBusy}<ExportProgressBar step={$t("exam.archive.gradedBusy")} fraction={gradedFraction} />{/if}
  {#if !gradedUrl && !gradedBusy && !gradedNone}
    <!-- Before the first run the pane itself offers the labelled button. -->
    <div class="flex flex-col items-center justify-center gap-3 rounded-md border border-dashed border-line-strong p-6 text-center text-sm text-muted">
      {$t("exam.archive.gradedEmpty")}
      <Button size="sm" icon={faArrowsRotate} onClick={renderGraded}>{$t("exam.archive.gradedCreate")}</Button>
    </div>
  {:else}
    {@render pdfPane(gradedBusy, $t("exam.archive.gradedBusy"), gradedUrl, gradedNone ? $t("exam.archive.gradedNone") : "")}
  {/if}
  {#if gradedWarnings.length}
    <Alert severity="warning" title={$t("export.dialog.doneWithWarnings")}>
      <ul class="list-disc pl-5">{#each gradedWarnings as w}<li>{w}</li>{/each}</ul>
    </Alert>
  {/if}
{/snippet}

{#snippet zipAction()}
  <Button size="sm" iconOnly icon={actionIcons.download} loading={running} disabled={running || !canDownload} ariaLabel={$t("exam.archive.zipDownload")} title={$t("exam.archive.zipDownload")} onClick={download} />
{/snippet}
{#snippet zipControls()}
  <span class="flex items-center gap-1.5 text-warning-fg"><Icon icon={faTriangleExclamation} />{$t("exam.archive.zipNoticeShort")}</span>
  <InfoTip text={$t("export.exam.notice")} />
{/snippet}
{#snippet zipBody()}
  <div class="min-h-0 flex-1 overflow-auto">
    <ExportOptionList {options} bind:checked bind:reviewPrint={zipReview} {hasReviews} disabled={running} />
    <div class="mt-3 border-t border-line pt-3">
      <OptionTile type="checkbox" compact checked={backup} disabled={running} icon={faLock} title={$t("exam.archive.backupOption")} text={$t("exam.archive.backupOptionText")} onToggle={(on) => (backup = on)}>
        {#snippet titleExtra()}<InfoTip text={$t("export.backup.intro")} />{/snippet}
      </OptionTile>
      {#if backup}<div {@attach revealInList}><BackupFields class="mt-3" intro={false} bind:password bind:passwordRepeat bind:withoutCode disabled={running} /></div>{/if}
    </div>
  </div>
  {#if running}<ExportProgressBar {step} {fraction} />{/if}
  {#if error}<Alert severity="danger">{error}</Alert>{/if}
  {#if done && warnings.length}
    <Alert severity="warning" title={$t("export.dialog.doneWithWarnings")}>
      <ul class="list-disc pl-5">{#each warnings as w}<li>{w}</li>{/each}</ul>
    </Alert>
  {/if}
{/snippet}

<PageShell width="fluid">
  <ExamPageHeader {examId} step="export" title={$t("exam.archive.title")} hint={$t("exam.archive.intro")} helpTopic="stats" />

  {#if loadError}
    <Alert severity="danger">{loadError}</Alert>
  {:else if !ready}
    <div class="text-muted">{$t("exam.page.loading")}</div>
  {:else}
    <!-- From 2xl one row of fixed height: equal boxes; the PDFs and the option list fill and scroll inside. -->
    <div class="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2 2xl:h-[max(32rem,calc(100dvh-15.5rem))] 2xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(20rem,0.8fr)]">
      {@render box($t("exam.archive.sheetTitle"), $t("exam.archive.sheetIntro"), sheetAction, sheetControls, sheetBody)}
      <!-- Graded papers are built from the scans (issue #219). -->
      {#if $moduleOn("scans")}
      {@render box($t("exam.archive.gradedTitle"), $t("exam.archive.gradedIntro"), gradedAction, gradedControls, gradedBody)}
      {/if}
      {@render box($t("exam.archive.zipTitle"), "", zipAction, zipControls, zipBody, "lg:col-span-2 2xl:col-span-1")}
    </div>
  {/if}
</PageShell>
