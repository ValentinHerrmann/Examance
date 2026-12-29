<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  import { moduleOn } from "#lib/modules/modules";
  // The Print step (issue #212): the print plan with its jobs and ticks beside the compiled exam (the Exam tab's compile card).
  import { page } from "$app/state";
  import { goto } from "$app/navigation";
  import { untrack } from "svelte";
  import { browser } from "$app/env";
  import { get } from "svelte/store";
  import { loadExamCompileContext } from "#lib/grading/omrTemplatePrep";
  import { bindContext, buildExamItems, type ExamCompileContext } from "#lib/exam/examContext";
  import { resolveMcExercises } from "#lib/grading/mcExerciseHash";
  import { compileExamPreview, examSheetStatus, getCurrentExamVariant } from "#lib/exam/examPreview";
  import { examHasWithheldCode } from "#lib/exam/examDocument";
  import { saveExamLayout, withSavedExam, type ExamLayoutPatch } from "#lib/exam/saveExamLayout";
  import { contentStamp, DEFAULT_PRINT_PLAN } from "#lib/exam/examChecks";
  import { examChecksState, examNavContext } from "#lib/stores/shell";
  import { copiesUnavailable, loadStickerEntries } from "#lib/sharing/stickerEntries";
  import { examBaseMinutes } from "#lib/students/timeExtension";
  import type { StickerEntry } from "#lib/qr/stickerSheet";
  import { downloadBlob } from "#lib/utils/download";
  import { examFileName, FILE_KIND } from "#lib/export/fileName";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { createLoadGuard } from "#lib/utils/loadGuard";
  import ExamPreviewPanel, { type ExamPreviewStatus } from "#lib/components/exam/ExamPreviewPanel.svelte";
  import PrintPlan, { type PrintPreviews } from "#lib/components/exam/PrintPlan.svelte";
  import { printSettingsOf } from "#lib/exam/printLayout";
  import { filledButton } from "#lib/exam/examProgress";
  import ExamPageHeader from "#lib/components/exam/ExamPageHeader.svelte";
  import { t, translate } from "#lib/i18n";
  import { Alert, Button, PageShell } from "#lib/components/ui";
  import { faRotate } from "@fortawesome/free-solid-svg-icons";
  import CreateRetakeDialog from "#lib/components/students/CreateRetakeDialog.svelte";
  import type { ExamVersion } from "#lib/db/schema";
  import OmrPinList from "#lib/components/exam/OmrPinList.svelte";
  import { computeOmrTemplateHash } from "#lib/grading/omrTemplatePrep";
  import { deleteOmrTemplatePin, listOmrTemplatePins, pinOmrTemplate, pinsOfVersion } from "#lib/grading/omrTemplatePins";
  import PrintVersionsTable from "#lib/components/exam/PrintVersionsTable.svelte";
  import { bindVersion, boundVersion, defaultVersion, findVersion, hasSeveralVersions, nextRetakeLabel, versionsOf } from "#lib/exam/versions";
  import { versionsToCompile, type VersionSheets } from "#lib/exam/versionCompile";
  import { splitByVersion } from "#lib/exam/versionContent";
  import { unbindVersion } from "#lib/exam/versionPrint";
  import type { OmrPinSource, OmrTemplateCandidate } from "#lib/grading/omrTemplateChoice";

  let examId = $derived(page.params.id || "");
  let retakeDialog: ReturnType<typeof CreateRetakeDialog> | undefined = $state();
  // Bound to the version shown in the preview (issues #339, #348); `allExercises` holds every version's.
  let ctx = $state.raw<ExamCompileContext | null>(null);
  let activeVersionId = $derived(ctx ? boundVersion(ctx.exam).id : "");
  let several = $derived(!!ctx && hasSeveralVersions(ctx.exam));
  let loadError = $state("");
  let entries = $state.raw<StickerEntry[] | null>(null);
  let entriesError = $state("");
  let preview = $state<ExamPreviewStatus | undefined>(undefined);
  let compile = $state<((opts?: { solution?: boolean }) => Promise<void>) | undefined>(undefined);
  // Bumped when the print settings change, so the preview marks itself outdated.
  let layoutVersion = $state(0);
  // Only what the plan prints: the planned sheets while current, made sticker or copies PDFs as extra panes.
  let shown = $state<PrintPreviews | undefined>(undefined);
  // Several versions: the preview shows one version's compiled sheets (eye or compile in its row) or the made print files ("create print files").
  let view = $state<"version" | "files">("version");
  const paneTitle = { solution: "exam.print.job.solution", qr: "exam.print.job.qr", copies: "exam.print.job.copies", copiesA3: "exam.print.job.copiesA3", extra: "exam.print.extra.title" } as const;
  let examTitle = $derived(shown?.imposed ? ("exam.print.job.examBooklet" as const) : ("exam.print.job.exam" as const));
  let extraPanes = $derived(
    several && view === "version"
      ? []
      : (["exam", "solution", "qr", "copies", "copiesA3", "extra"] as const).flatMap((job) =>
          shown?.jobs[job] ? [{ id: job, title: $t(job === "exam" ? examTitle : paneTitle[job]), url: shown.jobs[job] ?? null, fileName: shown.fileNames[job] }] : []
        )
  );

  const key = () => get(sessionStore).sessionKey;
  let examItems = $derived(ctx ? buildExamItems(ctx.exercises, ctx.mcGroups) : []);
  let versionContents = $derived(ctx ? splitByVersion(ctx.exam, ctx.allExercises ?? ctx.exercises, ctx.allMcGroups ?? ctx.mcGroups) : null);
  // Personalised copies work with and without Examance grading (issue #272); only exercises without their code block them.
  let copiesBlocked = $derived(ctx ? copiesUnavailable(ctx.allExercises ?? ctx.exercises) : null);
  // Only a results-only import lacks the LaTeX to preview; an exam graded outside Examance still compiles (without scan aids).
  let resultsOnly = $derived(!!ctx && examHasWithheldCode(ctx.exercises));
  let hasMc = $derived(ctx ? resolveMcExercises(ctx.exercises, ctx.libraryExercises, ctx.mcGroups).length > 0 : false);
  // Pinned answer-sheet layouts (issue #239); exams graded outside Examance print no scan aids and get none.
  let pinnable = $derived(!!ctx && ctx.exam.digitalGrading !== false && !resultsOnly);
  let pinList = $state.raw<OmrTemplateCandidate[] | null>(null);
  let pinError = $state("");
  let currentHash = $state<string | undefined>(undefined);
  // Several versions: each version's compile status (read from the compile cache, never compiled), the version being compiled ("*" for all) and a failed compile.
  let statuses = $state.raw<ReadonlyMap<string, VersionSheets>>(new Map());
  let compiling = $state<string | null>(null);
  let versionError = $state("");
  let solutionPrinted = $derived(($examChecksState?.examId === examId ? $examChecksState.checks.printPlan : null)?.solution ?? DEFAULT_PRINT_PLAN.solution);
  let previewSheets = $derived(several && view === "version" ? { angabe: true, loesung: solutionPrinted } : { angabe: shown?.angabe ?? false, loesung: shown?.loesung ?? false });

  // The sidebar's print status (ticks and made files) plus what only this page sees: the last compile is outdated.
  let nav = $derived($examNavContext?.examId === examId ? $examNavContext : null);
  let printState = $derived(nav?.progress.print);
  let printStatus = $derived(printState?.ready && preview?.pdf === "stale" ? { ...printState, ready: false } : printState);
  let filled = $derived(filledButton("print", { loaded: !!loadError || (!!ctx && !!nav?.loaded), status: loadError ? undefined : printStatus, resultsOnly }));

  async function loadPins() {
    if (!ctx) return;
    const shown = ctx;
    try {
      const [pins, hash] = await Promise.all([listOmrTemplatePins(shown.exam.id, key()), computeOmrTemplateHash({ ...shown, examItems })]);
      if (ctx !== shown) return;
      [pinList, currentHash] = [pinsOfVersion(pins, boundVersion(shown.exam)), hash];
      pinError = "";
    } catch (err) {
      if (ctx !== shown) return;
      pinError = translate("exam.print.pins.loadFailed", { message: errorText(err) });
    }
  }

  /** Never blocks printing: a failed pin is reported under the jobs. */
  async function pin(source: OmrPinSource, versionId?: string) {
    if (!ctx || !pinnable) return;
    const shown = ctx;
    // Copies pin each version their students write, not only the tab's.
    const target = versionId && versionId !== activeVersionId ? bindContext(shown, versionId) : shown;
    try {
      const pinned = await pinOmrTemplate({ ...target, examItems: buildExamItems(target.exercises, target.mcGroups) }, source, key());
      if (!pinned || ctx !== shown) return;
      if (target !== shown) {
        await loadPins();
        return;
      }
      currentHash = pinned.hash;
      if (!(pinList ?? []).some((p) => p.hash === pinned.hash)) await loadPins();
    } catch (err) {
      if (ctx !== shown) return;
      pinError = translate("exam.print.pins.pinFailed", { message: errorText(err) });
    }
  }

  async function removePin(hash: string) {
    await deleteOmrTemplatePin(examId, hash);
    pinList = (pinList ?? []).filter((p) => p.hash !== hash);
  }

  const loadGuard = createLoadGuard();

  async function load(id: string) {
    const isStale = loadGuard.begin();
    // The previous exam's data goes at once: nothing of it may be shown or saved under this exam's URL.
    ctx = null;
    entries = null;
    entriesError = "";
    pinList = null;
    pinError = "";
    loadError = "";
    statuses = new Map();
    versionError = "";
    view = "version";
    await awaitSessionReady();
    let loaded: ExamCompileContext | null = null;
    try {
      loaded = await loadExamCompileContext(id, key());
      if (loaded) loaded = bindContext(loaded, findVersion(loaded.exam, page.url.searchParams.get("v")).id);
      if (isStale()) return;
      ctx = loaded;
      if (!loaded) loadError = translate("exam.page.examNotFoundOrDeleted");
      else {
        void loadPins();
        void refreshStatuses();
      }
    } catch (err) {
      if (isStale()) return;
      loadError = errorText(err);
    }
    try {
      const found = await loadStickerEntries(id, key(), examBaseMinutes(loaded?.exam));
      if (!isStale()) entries = found;
    } catch (err) {
      // A failed read is reported, never shown as "no students yet".
      if (!isStale()) entriesError = errorText(err);
    }
  }

  /** The compile card reloads the sources before compiling (they may have changed in another tab). */
  async function refreshSources() {
    const id = examId;
    const fresh = await loadExamCompileContext(id, key(), activeVersionId);
    if (fresh && id === examId && ctx?.exam.id === id) ctx = fresh;
  }

  /** The made PDFs and ticks are checked against the content stamp, which covers the print settings and every version. */
  function restamp(shown: ExamCompileContext) {
    const content = contentStamp(unbindVersion(shown.exam), shown.allExercises ?? shown.exercises);
    examChecksState.update((cs) => (cs && cs.examId === shown.exam.id && cs.stamps ? { ...cs, stamps: { ...cs.stamps, content } } : cs));
  }

  /** Before print files are made: takes changes from another tab or device over, so no file of an older state counts as made for the current one. */
  async function refreshBeforeMaking() {
    const stampOf = (c: ExamCompileContext) => contentStamp(unbindVersion(c.exam), c.allExercises ?? c.exercises);
    const before = ctx && stampOf(ctx);
    await refreshSources();
    if (!ctx || before === stampOf(ctx)) return;
    layoutVersion++;
    restamp(ctx);
  }

  /** Reads whether each version's sheets are compiled from its current sources (`ids`: only those); compiles nothing. */
  async function refreshStatuses(ids?: string[]) {
    const shown = ctx;
    if (!shown || !hasSeveralVersions(shown.exam) || resultsOnly) return;
    const wanted = ids ?? versionsOf(shown.exam).map((v) => v.id);
    const read = await Promise.all(
      wanted.map(async (id) => {
        const bound = bindContext(shown, id);
        try {
          return [id, await examSheetStatus({ ...bound, examItems: buildExamItems(bound.exercises, bound.mcGroups), key: key() })] as const;
        } catch {
          return [id, { angabe: "none", loesung: "none" }] as const;
        }
      }),
    );
    if (ctx?.exam.id !== shown.exam.id) return;
    const next = new Map(statuses);
    for (const [id, status] of read) next.set(id, status);
    statuses = next;
  }

  /** Compiles one version's task sheet (and the solution when it is printed): the previewed one through the preview, so it shows the result; unchanged sources come from the compile cache. */
  async function compileOne(versionId: string) {
    if (!ctx) return;
    if (versionId === activeVersionId && compile) await compile({ solution: solutionPrinted });
    else {
      const bound = bindContext(ctx, versionId);
      await compileExamPreview({ ...bound, examItems: buildExamItems(bound.exercises, bound.mcGroups), key: key(), solution: solutionPrinted ? undefined : false });
    }
    await refreshStatuses([versionId]);
  }

  // Compiles run one after the other: "create print files" pressed during a row's compile waits for it instead of skipping.
  let compileQueue: Promise<unknown> = Promise.resolve();
  function queued<T>(task: () => Promise<T>): Promise<T> {
    const run = compileQueue.then(task);
    compileQueue = run.catch(() => undefined);
    return run;
  }
  // Bumped by every eye click and "create print files": a compile that ends later shows its version only when nothing else was asked for meanwhile.
  let viewAsked = 0;

  /** A row's compile button: compiles exactly that version, then shows it. */
  function compileVersion(versionId: string) {
    const asked = viewAsked;
    void queued(async () => {
      compiling = versionId;
      versionError = "";
      try {
        await compileOne(versionId);
        if (asked === viewAsked) showVersion(versionId);
      } catch (err) {
        versionError = translate("versions.print.table.failed", { label: ctx ? findVersion(ctx.exam, versionId).label : "", message: errorText(err) });
      } finally {
        compiling = null;
      }
    });
  }

  /** "Compile all": only the versions whose printed sheets are not current, one after the other; a failure stops and is reported (the plan's button rethrows it). */
  const compileMissing = (rethrow = false) => queued(() => compileMissingNow(rethrow));

  async function compileMissingNow(rethrow: boolean) {
    if (!ctx) return;
    const shown = ctx;
    await refreshStatuses();
    compiling = "*";
    versionError = "";
    let current = "";
    try {
      for (const id of versionsToCompile(versionsOf(shown.exam).map((v) => v.id), statuses, solutionPrinted)) {
        current = id;
        await compileOne(id); // NOSONAR: one compile at a time
      }
    } catch (err) {
      versionError = translate("versions.print.table.failed", { label: findVersion(shown.exam, current).label, message: errorText(err) });
      if (rethrow) throw err;
    } finally {
      compiling = null;
    }
  }

  /** Shows another version in the preview (nothing compiles); its pinned layouts follow; the URL keeps it (`?v=<label>`). */
  function showVersion(versionId: string) {
    viewAsked++;
    view = "version";
    if (!ctx || versionId === activeVersionId) return;
    ctx = bindContext(ctx, versionId);
    layoutVersion++;
    pinList = null;
    void loadPins();
    const version = findVersion(ctx.exam, versionId);
    const url = new URL(page.url.href);
    if (version.id === defaultVersion(ctx.exam).id) url.searchParams.delete("v");
    else url.searchParams.set("v", version.label);
    // Kit's shallow routing: only the address bar changes; raw history calls conflict with its router.
    void goto(url, { state: page.state, shallow: true, replace: true });
  }

  /** The dialog saved a retake: reload and show it here, ready to print. */
  async function retakeCreated(version: ExamVersion) {
    await load(examId);
    showVersion(version.id);
  }

  /** One version's current compiled sheet (personalised copies need those of all their students' versions); never compiles: a version not compiled yet asks for it. */
  async function versionSheet(versionId: string, variant: "angabe" | "loesung" = "angabe"): Promise<Uint8Array> {
    if (!ctx) throw new Error(translate("exam.page.examNotFoundOrDeleted"));
    const bound = bindContext(ctx, versionId);
    const cached = await getCurrentExamVariant({ ...bound, examItems: buildExamItems(bound.exercises, bound.mcGroups), key: key() }, variant);
    if (!cached) throw new Error(translate("versions.print.table.compileFirst", { label: findVersion(ctx.exam, versionId).label }));
    return cached.pdfBytes;
  }

  /** One current compiled sheet; the job rows only offer it while it is current (the solution may be skipped). */
  async function currentPdf(variant: "angabe" | "loesung"): Promise<Uint8Array> {
    if (!ctx) throw new Error(translate("exam.page.examNotFoundOrDeleted"));
    const cached = await getCurrentExamVariant({ ...ctx, examItems, key: key() }, variant);
    if (!cached) throw new Error(translate("exam.print.ready.pdfStale"));
    return cached.pdfBytes;
  }

  const loadExamPdf = () => currentPdf("angabe");

  /** Print settings live on the exam (issue #220): the sheet's sticker spots and filler pages follow them, so the preview turns outdated. */
  async function savePrint(patch: ExamLayoutPatch) {
    if (!ctx) return;
    // Never the bound copy: it would store one version's breaks and label as the exam's own.
    const exam = await saveExamLayout(unbindVersion(ctx.exam), patch);
    const next = withSavedExam(ctx, bindVersion(exam, activeVersionId));
    if (!next) return;
    ctx = next;
    layoutVersion++;
    restamp(ctx);
    void refreshStatuses();
  }

  async function downloadPdf(variant: "angabe" | "loesung") {
    const bytes = await currentPdf(variant);
    if (!ctx) return;
    const kind = variant === "angabe" ? FILE_KIND.exam : FILE_KIND.solution;
    downloadBlob(new Blob([bytes as BlobPart], { type: "application/pdf" }), examFileName(ctx.exam, [kind], "pdf"));
  }

  // A compile through the preview (its version bumps) changes the shown version's row.
  $effect.pre(() => {
    const at = preview?.version;
    if (at !== undefined) untrack(() => void refreshStatuses(activeVersionId ? [activeVersionId] : undefined));
  });

  $effect.pre(() => {
    const id = examId;
    if (browser && id) untrack(() => void load(id));
  });
</script>

<PageShell width="fluid">
  <ExamPageHeader {examId} step="print" title={$t("exam.sidebar.print")} taskOpen={filled !== "next"} helpTopic="examCreation">
    {#snippet actions()}
      {#if ctx && !resultsOnly}
        <Button size="sm" variant="outlined" severity="secondary" icon={faRotate} disabled={!nextRetakeLabel(ctx.exam)} onClick={() => ctx && retakeDialog?.open(ctx.exam)}>{$t("versions.print.retake.action")}</Button>
      {/if}
    {/snippet}
  </ExamPageHeader>
  <CreateRetakeDialog bind:this={retakeDialog} onDone={retakeCreated} />

  {#if loadError}
    <Alert severity="danger" class="mb-6">{loadError}</Alert>
  {:else if !ctx}
    <div class="text-muted">{$t("exam.page.loading")}</div>
  {:else}
    <!-- One row: the plan beside the PDFs, which show only what the plan prints (issues #212, #220). -->
    <div class="grid min-w-0 grid-cols-1 items-start gap-x-6 gap-y-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <!-- The versions sit above the plan, so the preview keeps the whole right column. -->
      <div class="flex min-w-0 flex-col gap-4 xl:col-start-1 xl:row-start-1">
        {#if several && !resultsOnly}
          <PrintVersionsTable
            {examId}
            exam={ctx.exam}
            contents={versionContents}
            {entries}
            {statuses}
            solution={solutionPrinted}
            previewId={view === "version" ? activeVersionId : ""}
            {compiling}
            onCompile={compileVersion}
            onCompileAll={() => void compileMissing()}
            onShow={showVersion}
          />
          {#if versionError}<Alert severity="danger">{versionError}</Alert>{/if}
        {/if}
        <PrintPlan
          {examId}
          exam={ctx.exam}
          exerciseCount={ctx.exercises.length}
          {entries}
          {entriesError}
          {preview}
          {hasMc}
          copiesUnavailable={copiesBlocked}
          {loadExamPdf}
          {downloadPdf}
          {compile}
          refresh={refreshBeforeMaking}
          createFilled={filled === "createFiles"}
          print={printSettingsOf(ctx.exam)}
          onPrintChange={savePrint}
          onPin={pin}
          versionPlan={several ? { exam: ctx.exam, loadPdf: (id) => versionSheet(id) } : undefined}
          versions={several ? { statuses, loadSheet: versionSheet, compileMissing: () => compileMissing(true) } : undefined}
          {activeVersionId}
          onShowFiles={() => {
            viewAsked++;
            view = "files";
          }}
          bind:shown
        >
          {#snippet pins()}
            {#if pinnable && $moduleOn("scans")}<OmrPinList pins={pinList} error={pinError} {currentHash} onRemove={removePin} />{/if}
          {/snippet}
        </PrintPlan>
      </div>
      <div class="min-w-0 xl:contents">
        {#if resultsOnly}
          <Alert class="xl:col-start-2 xl:row-start-1" severity="info" title={$t("exam.resultsOnly.badge")}>{$t("exam.resultsOnly.noCompile")}</Alert>
        {:else}
          {#key activeVersionId}
          <ExamPreviewPanel
            exam={ctx.exam}
            exercises={ctx.exercises}
            libraryExercises={ctx.libraryExercises}
            mcGroups={ctx.mcGroups}
            {examItems}
            loaded
            {layoutVersion}
            {refreshSources}
            toolbar={false}
            {extraPanes}
            sheets={previewSheets}
            currentOnly
            emptyHint={$t(several && view === "version" ? "versions.print.table.previewEmpty" : "exam.print.previewEmpty")}
            bind:compile
            bind:status={preview}
          />
          {/key}
        {/if}
      </div>
    </div>
  {/if}
</PageShell>
