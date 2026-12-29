<script lang="ts">
  import { errorMessage, errorText } from "#lib/utils/errorText";
  import { moduleEnabled } from "#lib/modules/modules";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import { filledButton } from "#lib/exam/examProgress";
  import { newTrashGroup } from "#lib/trash/group";
  import { TRASH_DAYS } from "#lib/trash/localTrash";
  import { page } from "$app/state";
  import { beforeNavigate } from "$app/navigation";
  import { browser } from "$app/env";
  import {
    detectHardware,
    PipelineMonitor,
    type HardwareProfile,
  } from "#lib/hardware/detect";
  import { joinKey } from "#lib/crypto/pseudonymKey";
  import { sessionStore, awaitSessionReady, isUnlocked } from "#lib/stores/session";
  import { mayGuardLeave, resumeNavigation } from "#lib/stores/navigationStore";
  import { storagePolicyStore } from "#lib/stores/storagePolicy";
  import { askConfirm, askText, tellUser } from "#lib/stores/appDialogs";
  import { loadExamMcExercises } from "#lib/grading/mcExamLoad";
  import { versionCandidatesLoader } from "#lib/grading/omrTemplatePins";
  import { omrAnswerKeysOf } from "#lib/grading/mcRerun";
  import { versionsOf } from "#lib/exam/versions";
  import { isMcQuestion } from "#lib/grading/mcScore";
  import { omrSettingsStore } from "#lib/stores/omrSettings";
  import { api } from "#lib/api/client";
  import { submissionRepository } from "#lib/repositories/submissionRepository";
  import { examRepository } from "#lib/repositories/examRepository";
  import { examFileName, FILE_KIND, type ExamFileFields } from "#lib/export/fileName";
  import { studentRepository } from "#lib/repositories/studentRepository";
  import type { GradingReviewItem, StudentRecord, PseudonymVersion } from "#lib/db/schema";
  import { scoreRepository } from "#lib/repositories/scoreRepository";
  import { onMount, onDestroy } from "svelte";
  import { get } from "svelte/store";
  import { WorkerPool } from "#lib/workers/pool";
  import { spawnOmrWorker, spawnQrWorker } from "#lib/workers/spawn";
  import type {
    QrWorkerRequest,
    QrWorkerResponse,
  } from "#lib/workers/qrWorker";
  import type {
    OmrTiltRequest,
    OmrTiltResponse,
    OmrWorkerRequest,
    OmrWorkerResponse,
  } from "#lib/workers/omrWorker";
  import { parseStudentQr } from "#lib/utils/studentQr";
  import { idOfFallbackCode } from "#lib/scan/pageGrouping";
  import { ingestScans } from "#lib/scan/ingest";
  import { IngestStopped, type IngestProgress, type IngestWarning, type OmrContext, type OmrSummary } from "#lib/scan/ingestTypes";
  import { deleteScans, hasInk, removeOrphanedUnmatched, splitScan, SplitRefused, type ScannedSubmissionItem } from "#lib/scan/scanActions";
  import { examNavContext } from "#lib/stores/shell";
  import HardwareProfileCard from "#lib/components/scanning/HardwareProfileCard.svelte";
  import UploadButton from "#lib/components/scanning/UploadButton.svelte";
  import UploadStatus from "#lib/components/scanning/UploadStatus.svelte";
  import ScanDropZone from "#lib/components/scanning/ScanDropZone.svelte";
  import { Alert, Button, PageShell } from "#lib/components/ui";
  import UnmatchedScans from "#lib/components/scanning/UnmatchedScans.svelte";
  import MergeScansDialog from "#lib/components/scanning/MergeScansDialog.svelte";
  import ScannedSubmissionsTable from "#lib/components/scanning/ScannedSubmissionsTable.svelte";
  import ScanPreviewDialog from "#lib/components/scanning/ScanPreviewDialog.svelte";
  import GradedPdfDialog from "#lib/components/scanning/GradedPdfDialog.svelte";
  import RearrangePagesDialog from "#lib/components/scanning/RearrangePagesDialog.svelte";
  import StraightenPagesDialog from "#lib/components/scanning/StraightenPagesDialog.svelte";
  import UploadNotes from "#lib/components/scanning/UploadNotes.svelte";
  import { downloadScanReport, type ScanReportRow } from "#lib/scan/scanReport";
  import { printableReviewOf } from "#lib/sharing/reviewService";
  import type { ReviewPrintOptions } from "#lib/export/reviewPrint";
  import { t, translate } from "#lib/i18n";
  import { createLoadGuard } from "#lib/utils/loadGuard";
  import { renderGradedPdf } from "#lib/export/gradedPdf";
  import { assertNoUnconfirmedAgentScores } from "#lib/grading/agentSuggestions";
  import { downloadBlob } from "#lib/utils/download";

  const examId = page.params.id || "";

  // Raw: hwProfile/monitor feed PipelineMonitor and the worker pools.
  let hwProfile: HardwareProfile = $state.raw({
    logicalCores: 4,
    estimatedRAMGB: 8,
    simdSupported: true,
    fileSystemAccessAPI: true,
    recommendedMode: "parallel",
  });
  let monitor: PipelineMonitor | undefined = $state.raw();
  /** Mirrors the monitor, which is no state of its own. */
  let constrained = $state(false);
  let isProcessing = $state(false);
  /** True only while `ingestScans` runs; plain, as only `refreshUnmatched` reads it. */
  let ingesting = false;
  let progress = $state(0);
  let statusText = $state(translate("scanning.status.ready"));

  // Raw: records go back to repositories.
  let scannedSubmissions: ScannedSubmissionItem[] = $state.raw([]);
  // Starts true: the overview must not flash "no submissions yet" while the first fetch is still in flight (see loadScannedSubmissions()).
  let isLoadingSubmissions = $state(true);
  // A failed list read hides the table (an empty one would say "no submissions yet"); `readError` covers the other reads.
  let submissionsLoadError = $state("");
  let readError = $state("");
  let qrPool: WorkerPool<QrWorkerRequest, QrWorkerResponse> | null = null;
  let omrPool: WorkerPool<OmrWorkerRequest | OmrTiltRequest, OmrWorkerResponse | OmrTiltResponse> | null = null;

  /** Per exam version label: the templates a page may have been printed with, pins newest first, then the current layout (issues #239, #339, #348). */
  let omrContextFor: ((label?: string) => Promise<OmrContext | null>) | null = null;
  let omrAvailable = false;
  let omrBanner = $state("");
  /** The last upload's notes, shown by `UploadNotes`. */
  let uploadWarnings = $state.raw<IngestWarning[]>([]);
  /** The last upload's scan report (where every page went); kept in this tab only. */
  let uploadReport = $state.raw<ScanReportRow[] | null>(null);
  let previewDialog: ScanPreviewDialog | undefined = $state();
  let rearrangeDialog: RearrangePagesDialog | undefined = $state();
  let straightenDialog: StraightenPagesDialog | undefined = $state();
  let mergeDialog: MergeScansDialog | undefined = $state();
  /** Scans no student could be found for: listed above the table with an "Assign" link. */
  let unmatchedScans = $derived(scannedSubmissions.filter((item) => !item.studentName && (item.fallbackCode.startsWith("UNMATCHED-") || idOfFallbackCode(item.fallbackCode) !== null)));
  /** Null until `loadOmrContext` knows; without MC the template only serves the score boxes in grading. */
  let examHasMc: boolean | null = null;
  /** The exam's fields for download names (issue #337); empty until read. */
  let fileExam = $state.raw<ExamFileFields>({});

  /** Loads the exam's OMR template + MC answer key, gating auto-grading on a fresh (non-stale) template. Exams without MC skip it here: a visit never compiles, the template follows an upload (`prepareScoreBoxTemplate`). */
  async function loadOmrContext() {
    await awaitSessionReady();
    const key = get(sessionStore).sessionKey;
    // Only the download names need it: they fall back to generic ones, and the page says why.
    examRepository.getById(examId, key).then((exam) => { if (exam) fileExam = exam; }).catch((err) => (readError = translate("exam.page.examLoadFailed", { message: errorText(err) })));
    const mcExercises = await loadExamMcExercises(examId, key).catch(() => []);
    // Without automatic MC detection (issue #219) the scans are read like an exam without MC: MC points are typed in grading.
    examHasMc = mcExercises.length > 0 && moduleEnabled("omr");
    if (!examHasMc) {
      omrAvailable = false;
      omrBanner = "";
      return;
    }
    await prepareOmrContext(key, mcExercises, false);
  }

  /** After an upload to an exam without MC: refreshes the template in the background so grading can fill the printed score boxes (issue #187). */
  function prepareScoreBoxTemplate() {
    if (examHasMc !== false) return;
    void prepareOmrContext(get(sessionStore).sessionKey, [], true).finally(() => (omrAvailable = false));
  }

  /** `quiet` (exam without MC): the template only serves the score boxes in grading, so its preparation never shows a banner here. */
  async function prepareOmrContext(key: CryptoKey | null, mcExercises: Awaited<ReturnType<typeof loadExamMcExercises>>, quiet: boolean) {
    const banner = (message: string) => {
      if (!quiet) omrBanner = message;
    };
    try {
      const candidatesOf = versionCandidatesLoader(examId, key);
      let captured = false;
      // Pins first (issue #239): sheets printed before a later edit are read with the layout they were printed with.
      const res = await candidatesOf(undefined, (msg) => {
        captured = true;
        banner(`${translate("scanning.omrBanner.autoPreparing")} - ${msg}`);
      });
      if (res.candidates.length === 0) {
        omrAvailable = false;
        banner(translate("scanning.omrBanner.autoPrepareFailed", { message: res.currentError ?? res.pinsError ?? translate("scanning.examContextNotFound") }));
        return;
      }
      const answerKeys = omrAnswerKeysOf(mcExercises);
      // Another version loads on its first scanned page.
      omrContextFor = async (label) => {
        const found = await candidatesOf(label);
        return found.candidates.length ? { templates: found.candidates, answerKeys } : null;
      };
      omrAvailable = true;
      // Without MC the templates only serve the score boxes in grading: every version's is prepared.
      if (quiet) for (const v of versionsOf(get(examNavContext)?.exam ?? { id: examId })) await candidatesOf(v.id); // NOSONAR: one compile at a time
      if (res.pinsError) banner(translate("scanning.omrBanner.pinsFailed", { message: res.pinsError }));
      else banner(captured ? translate("scanning.omrBanner.autoPrepared") : "");
    } catch (err) {
      console.error("Failed to load OMR context:", err);
      omrAvailable = false;
      banner("");
    }
  }

  onMount(() => {
    if (browser) {
      hwProfile = detectHardware();
      monitor = new PipelineMonitor(hwProfile);
      constrained = monitor.inConstrainedMode;
      monitor.on("downgrade", () => {
        constrained = true;
        statusText = translate("scanning.status.memoryDowngraded");
      });
      qrPool = new WorkerPool(spawnQrWorker, monitor);
      omrPool = new WorkerPool(spawnOmrWorker, monitor);
      refreshUnmatched();
      loadScannedSubmissions();
      loadOmrContext();
    }

    return () => {
      qrPool?.terminate();
      omrPool?.terminate();
    };
  });

  // Leaving ends the worker pools, which stops a running upload half-saved: ask first (#462). Closing the tab gets the browser's own prompt.
  let leavingUpload = false;
  beforeNavigate((nav) => {
    const target = nav.to?.url;
    if (!isProcessing || leavingUpload || !mayGuardLeave(get(isUnlocked), target)) return;
    nav.cancel();
    if (nav.type === "leave" || !target) return;
    void askConfirm(translate("scanning.status.leaveWhileUploading"), { severity: "danger" }).then((leave) => {
      if (!leave) return;
      leavingUpload = true;
      resumeNavigation(target, nav.type === "popstate" ? nav.delta : undefined);
    });
  });

  // Many actions reload the list at once: only the newest read may write it.
  const listGuard = createLoadGuard();

  async function loadScannedSubmissions() {
    const isStale = listGuard.begin();
    isLoadingSubmissions = true;
    try {
      await awaitSessionReady();
      const key = get(sessionStore).sessionKey;
      const submissions = await submissionRepository.getByExamId(examId, key);
      const students = await studentRepository.getByExamId(examId, key);

      // Rows meet on the join key, whatever pseudonym version each is stored at (issue #177).
      const studentMap = new Map<string, StudentRecord>();
      for (const st of students) {
        if (st.pseudonymHmac) studentMap.set(await joinKey(st), st);
        if (st.fallbackCode) studentMap.set(st.fallbackCode, st);
      }

      // Only a version-1 value may still be the raw QR text; a keyed one never is.
      const rawOf = (row: { pseudonymHmac: string; pseudonymVersion?: PseudonymVersion }) =>
        row.pseudonymVersion === 2 ? undefined : row.pseudonymHmac;

      const items: ScannedSubmissionItem[] = [];
      for (const sub of submissions) {
        const st = sub.pseudonymHmac ? studentMap.get(await joinKey(sub)) : undefined;

        let sName = st?.studentName;
        let sNumber = st?.studentNumber;
        let fCode = st?.fallbackCode;

        const qrCandidate =
          [st?.pseudonymRaw, st && rawOf(st), rawOf(sub), fCode].find((v) => v?.includes('_')) ?? null;

        if (qrCandidate) {
          const parsed = parseStudentQr(qrCandidate);
          if (parsed) {
            sName = sName || parsed.displayName;
            sNumber = sNumber || parsed.studentNumber;
            if (!fCode || fCode === "UNKNOWN" || fCode.length === 64) {
              fCode = parsed.displayName;
            }
          }
        }

        if (!fCode || fCode === "UNKNOWN") {
          fCode = sName || (sub.pseudonymHmac.length > 16 ? sub.pseudonymHmac.substring(0, 8) : sub.pseudonymHmac);
        }

        items.push({
          id: sub.id,
          pseudonymHmac: sub.pseudonymHmac,
          pseudonymVersion: sub.pseudonymVersion,
          fallbackCode: fCode,
          studentName: sName,
          studentNumber: sNumber,
          createdAt: sub.createdAt || new Date().toISOString(),
          scanCt: sub.scanCt,
          scanIv: sub.scanIv,
          totalScore: sub.totalScore,
          annotationCt: sub.annotationCt,
          annotationIv: sub.annotationIv,
          hasAnnotations: sub.hasAnnotations,
          tiltedPages: sub.tiltedPages,
          fromList: st?.fromList,
        });
      }

      if (isStale()) return;
      scannedSubmissions = items;
      submissionsLoadError = "";
    } catch (err) {
      console.error("Failed to load scanned submissions:", err);
      if (!isStale()) submissionsLoadError = translate("scanning.errorLoadSubmissions", { message: errorText(err) });
    } finally {
      if (!isStale()) isLoadingSubmissions = false;
    }
  }

  async function handleDeleteScan(item: ScannedSubmissionItem) {
    if (!(await askConfirm(`${translate("scanning.confirmDeleteScan")}\n\n${translate("common.trashHint", { days: TRASH_DAYS })}`, { severity: "danger", confirmText: translate("common.delete") }))) return;
    try {
      await deleteScans(examId, [item], { group: newTrashGroup(), key: get(sessionStore).sessionKey });
      await refreshUnmatched();
      await loadScannedSubmissions();
    } catch (err: unknown) {
      void tellUser(translate("scanning.errorDeleteScan", { message: errorMessage(err) || String(err ?? "") }), { severity: "error" });
    }
  }

  function isGraded(item: ScannedSubmissionItem): boolean {
    return item.totalScore !== undefined || hasInk(item);
  }

  async function handleDeleteGrading(item: ScannedSubmissionItem) {
    if (!(await askConfirm(`${translate("scanning.confirmDeleteGrading")}\n\n${translate("common.trashHint", { days: TRASH_DAYS })}`, { severity: "danger", confirmText: translate("common.delete") }))) return;
    try {
      const key = get(sessionStore).sessionKey;
      await submissionRepository.clearGrading(examId, item.id, key);
      await loadScannedSubmissions();
    } catch (err: unknown) {
      void tellUser(translate("scanning.errorDeleteGrading", { message: errorMessage(err) || String(err ?? "") }), { severity: "error" });
    }
  }

  let exportingId: string | null = $state(null);
  // The paper whose download waits for the review print choice (only papers with an objection ask).
  let reviewAsk: { item: ScannedSubmissionItem; items: GradingReviewItem[] } | null = $state.raw(null);

  async function handleExportPdf(item: ScannedSubmissionItem) {
    const items = await printableReviewOf(examId, item.id);
    if (items.length > 0) reviewAsk = { item, items };
    else await exportPdf(item);
  }

  /** Copies the paper out of `reviewAsk` before clearing it: the dialog's `{@const}` view of it is already null afterwards. */
  async function confirmReviewPrint(options: ReviewPrintOptions) {
    if (!reviewAsk) return;
    const { item, items } = reviewAsk;
    reviewAsk = null;
    await exportPdf(item, { items, options });
  }

  async function exportPdf(item: ScannedSubmissionItem, review?: { items: GradingReviewItem[]; options: ReviewPrintOptions }) {
    exportingId = item.id;
    try {
      const { sessionKey, fallbackSessionKey } = get(sessionStore);
      const key = sessionKey || fallbackSessionKey;
      if (!key) throw new Error("Session not unlocked");

      const sub = await submissionRepository.getById(examId, item.id, key);
      if (!sub) throw new Error("Scan data not found");
      const scores = await scoreRepository.getBySubmissionId(examId, sub.id, key);
      // The same release block as every other graded-PDF path (issue #361).
      assertNoUnconfirmedAgentScores(scores);

      const bytes = await renderGradedPdf(sub, scores, key, { fallbackKey: fallbackSessionKey, studentName: item.studentName, review });
      downloadBlob(new Blob([bytes as BlobPart], { type: "application/pdf" }), examFileName(fileExam, [item.fallbackCode || item.id, FILE_KIND.graded], "pdf"));
    } catch (err: unknown) {
      void tellUser(translate("scanning.errorExportPdf", { message: errorMessage(err) || String(err ?? "") }), { severity: "error" });
    } finally {
      exportingId = null;
    }
  }

  async function handleDeleteAllScans() {
    if (scannedSubmissions.length === 0) return;
    const confirmed = await askConfirm(
      `${translate("scanning.confirmDeleteAllScans", { count: scannedSubmissions.length })}\n\n${translate("common.trashHint", { days: TRASH_DAYS })}`,
      { severity: "danger", confirmText: translate("common.delete") },
    );
    if (!confirmed) return;
    try {
      // One trash entry for the whole action (issue #125).
      await deleteScans(examId, scannedSubmissions, { group: newTrashGroup(), key: get(sessionStore).sessionKey });
      await refreshUnmatched();
      await loadScannedSubmissions();
    } catch (err: unknown) {
      void tellUser(translate("scanning.errorDeleteAllScans", { message: errorMessage(err) || String(err ?? "") }), { severity: "error" });
    }
  }

  /** A failed read stops before the orphan cleanup below, which would otherwise delete students still linked. */
  async function refreshUnmatched() {
    // An upload saves a student before its submission: a cleanup in between would delete that student (C4).
    if (ingesting) return;
    try {
      await awaitSessionReady();
      await removeOrphanedUnmatched(examId, get(sessionStore).sessionKey);
      readError = "";
    } catch (err) {
      console.error("Failed to refresh unmatched students:", err);
      readError = translate("scanning.errorLoadSubmissions", { message: errorText(err) });
    }
  }

  /** Maps the ingest module's progress events onto the panel's bar and status line. */
  function showIngestProgress(p: IngestProgress) {
    progress = p.progress;
    if (p.phase === "analyzing") {
      statusText = translate("scanning.status.analyzingFiles");
    } else if (p.phase === "scanning") {
      statusText = translate("scanning.status.scanningPage", { current: p.current, total: p.total, fileName: p.fileName });
    } else {
      statusText = translate("scanning.status.savingBooklet", { current: p.current, total: p.total, pages: p.pages });
    }
  }

  function alignmentBanner(omr: OmrSummary): string {
    const fiducialDetail =
      omr.minFiducialsFound !== null
        ? translate("scanning.omrBanner.alignmentFiducialDetail", {
            found: omr.minFiducialsFound,
            missing: omr.missingCorners.join(", "),
          })
        : "";
    return translate("scanning.omrBanner.alignmentFailed", { count: omr.alignmentFailures, fiducialDetail });
  }

  let uploadDisabledReason = $derived($examNavContext?.exam?.digitalGrading === false ? $t("exam.layout.grading.off") : "");
  let nav = $derived($examNavContext?.examId === examId ? $examNavContext : null);
  // Scans without a student keep the step open. A list once shown stays known while it reloads.
  let listLoaded = $derived(!isLoadingSubmissions || scannedSubmissions.length > 0);
  let filled = $derived(
    filledButton("scan", {
      loaded: !!submissionsLoadError || (listLoaded && !!nav?.loaded),
      status: submissionsLoadError ? undefined : { done: scannedSubmissions.length > 0 && unmatchedScans.length === 0 },
      digitalGrading: nav?.exam?.digitalGrading,
      busy: isProcessing,
    }),
  );
  let uploadDisabled = $derived(isProcessing || !!uploadDisabledReason);

  function downloadReport() {
    if (uploadReport) void downloadScanReport(examId, fileExam, uploadReport, get(sessionStore).sessionKey).catch((err) => (readError = errorText(err)));
  }

  async function handleFiles(files: File[]) {
    if (files.length === 0) return;
    isProcessing = true;
    uploadWarnings = [];
    uploadReport = null;
    try {
      ingesting = true;
      const result = await ingestScans(files, {
        examId,
        getSessionKey: () => get(sessionStore).sessionKey,
        qrPool,
        omrPool,
        tiltPool: omrPool,
        getOmrContext: (label) => (omrAvailable && omrContextFor ? omrContextFor(label) : null),
        exam: get(examNavContext)?.exam ?? undefined,
        omrSettings: get(omrSettingsStore),
        monitor,
        onProgress: showIngestProgress,
        pageCodes: get(examNavContext)?.exam?.pageCodes === true,
      }).finally(() => (ingesting = false));
      prepareScoreBoxTemplate();
      await refreshUnmatched();
      await loadScannedSubmissions();
      statusText = translate("scanning.status.complete", {
        fileCount: result.fileCount,
        pageCount: result.pageCount,
        bookletCount: result.bookletCount,
      });
      if (omrAvailable && result.omr.alignmentFailures > 0) omrBanner = alignmentBanner(result.omr);
      uploadWarnings = result.warnings;
      uploadReport = result.report;
    } catch (err) {
      console.error("[scan] ingest failed:", err);
      let message = errorText(err);
      if (err instanceof IngestStopped) message = translate(`scanning.status.stopped.${err.reason}`);
      statusText = translate("scanning.status.failed", { message });
    } finally {
      // Always, so a failed upload never leaves the panel disabled (F9).
      isProcessing = false;
    }
  }

  async function afterStraighten(message: string, ids: string[]) {
    uploadWarnings = uploadWarnings.filter((w) => w.kind !== "tiltedPages" || !ids.includes(w.submissionId));
    await afterRearrange(message);
  }

  function openMerge(id: string) {
    const item = scannedSubmissions.find((s) => s.id === id);
    if (item) void mergeDialog?.open(item, scannedSubmissions);
  }

  async function afterMerge(message: string) {
    await refreshUnmatched();
    await afterRearrange(message);
  }

  async function afterRearrange(message: string) {
    await loadScannedSubmissions();
    void tellUser(message);
  }

  async function handleSplitSubmission(item: ScannedSubmissionItem) {
    const input = await askText(translate("scanning.splitPrompt"));
    if (!input) return;
    const splitPage = parseInt(input, 10);
    if (isNaN(splitPage) || splitPage <= 1) {
      void tellUser(translate("scanning.splitInvalidPage"), { severity: "error" });
      return;
    }
    const session = get(sessionStore);
    try {
      const result = await splitScan(examId, item, splitPage, { key: session.sessionKey, fallbackKey: session.fallbackSessionKey });
      await refreshUnmatched();
      await loadScannedSubmissions();
      void tellUser(translate("scanning.splitSuccess", result));
    } catch (err: unknown) {
      if (err instanceof SplitRefused) {
        void tellUser(translate(err.key, err.params), { severity: "error" });
        return;
      }
      console.error("Split submission failed:", err);
      void tellUser(translate("scanning.splitError", { message: errorMessage(err) || String(err ?? "") }), { severity: "error" });
    }
  }
</script>

<PageShell width="fluid">
  <ScanDropZone disabled={uploadDisabled} onFiles={handleFiles} onRejected={() => (readError = $t("scanning.uploadPanel.pdfOnly"))} />
  <ExamPageHeader {examId} step="scan" title={$t("scanning.pageTitle")} taskOpen={filled !== "next"} helpTopic="scanning">
    {#snippet actions()}
      <UploadButton variant={filled === "upload" ? "solid" : "outlined"} {isProcessing} disabledReason={uploadDisabledReason} onFiles={handleFiles} />
    {/snippet}
  </ExamPageHeader>

  {#if omrBanner}
    <Alert severity="warning" class="my-2 xl:my-4">{omrBanner}</Alert>
  {/if}
  <UploadNotes warnings={uploadWarnings} onRearrange={(id, label) => rearrangeDialog?.open(id, label)} onStraighten={(id, label) => straightenDialog?.open([{ id, label }])} onDownloadReport={uploadReport ? downloadReport : undefined} />

  <UploadStatus {isProcessing} {progress} {statusText}>
    <HardwareProfileCard {hwProfile} inConstrainedMode={constrained} />
  </UploadStatus>

  {#if readError}
    <Alert severity="danger" class="my-2 xl:my-4" onDismiss={() => (readError = "")}>{readError}</Alert>
  {/if}

  <UnmatchedScans items={unmatchedScans} disabled={isProcessing} onAssign={(id) => openMerge(id)} />

  {#if submissionsLoadError}
    <Alert severity="danger" class="my-2 xl:my-4">
      {submissionsLoadError}
      {#snippet actions()}
        <Button variant="outlined" severity="danger" size="sm" onClick={loadScannedSubmissions}>{$t("common.retry")}</Button>
      {/snippet}
    </Alert>
  {:else}
    <ScannedSubmissionsTable
      {examId}
      {scannedSubmissions}
      loading={isLoadingSubmissions}
      {exportingId}
      busy={isProcessing}
      {isGraded}
      onPreview={(item) => void previewDialog?.open(item)}
      onExportPdf={handleExportPdf}
      onSplit={handleSplitSubmission}
      onStraighten={(item) => straightenDialog?.open([{ id: item.id, label: item.studentName || item.fallbackCode }])}
      onStraightenAll={(items) => straightenDialog?.open(items.map((item) => ({ id: item.id, label: item.studentName || item.fallbackCode })))}
      onRestore={(item) => straightenDialog?.restore({ id: item.id, label: item.studentName || item.fallbackCode })}
      onRearrange={(item) => rearrangeDialog?.open(item.id, item.studentName || item.fallbackCode)}
      onMerge={(item) => openMerge(item.id)}
      onDeleteGrading={handleDeleteGrading}
      onDelete={handleDeleteScan}
      onDeleteAll={handleDeleteAllScans}
    />
  {/if}
</PageShell>

<RearrangePagesDialog bind:this={rearrangeDialog} {examId} onDone={afterRearrange} />
<MergeScansDialog bind:this={mergeDialog} {examId} onDone={afterMerge} />
<StraightenPagesDialog bind:this={straightenDialog} {examId} onDone={afterStraighten} onDismiss={loadScannedSubmissions} />

{#if reviewAsk}
  <GradedPdfDialog onClose={() => (reviewAsk = null)} onConfirm={confirmReviewPrint} />
{/if}

<ScanPreviewDialog bind:this={previewDialog} {examId} exam={fileExam} />
