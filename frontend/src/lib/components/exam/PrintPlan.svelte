<script lang="ts" module>
  import { errorText } from "#lib/utils/errorText";
  /** The panes of the Print step's preview. */
  export interface PrintPreviews {
    angabe: boolean;
    loesung: boolean;
    /** `extra` is the exam-independent extra sheet (issue #228); `exam` and `solution` with several versions hold every printed version's sheet. */
    jobs: Partial<Record<"exam" | "solution" | "qr" | "copies" | "copiesA3" | "extra", string>>;
    /** Download names of those PDFs, as the plan's own buttons save them (issue #337). */
    fileNames: Partial<Record<"exam" | "solution" | "qr" | "copies" | "copiesA3" | "extra", string>>;
    /** The `exam` file is imposed as A3 booklet sheets. */
    imposed: boolean;
  }
</script>

<script lang="ts">
  import { onDestroy, tick, untrack, type Snippet } from "svelte";
  import type { OmrPinSource } from "#lib/grading/omrTemplateChoice";
  import { faArrowsRotate, faCircleCheck, faCircleInfo, faKey, faLayerGroup, faPrint, faTriangleExclamation, faUser } from "@fortawesome/free-solid-svg-icons";
  import { downloadBlob } from "#lib/utils/download";
  import { createPrintFiles, type SavedFile } from "#lib/exam/printFiles.svelte";
  import { printFilesState, printFileState, type PrintFileState } from "#lib/exam/printFileState";
  import { printReadiness } from "#lib/exam/printReadiness";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import SectionHeading from "#lib/components/help/SectionHeading.svelte";
  import { t } from "#lib/i18n";
  import { compileExtraSheet } from "#lib/exam/examPreview";
  import { examStepHref } from "#lib/exam/steps";
  import { examChecksState } from "#lib/stores/shell";
  import { saveExamChecks } from "#lib/exam/examChecksService";
  import {
    DEFAULT_PRINT_PLAN,
    type StepChecks,
    printCheckChanged,
    printCheckValid,
    largePrintOf,
    printJobs,
    printMadeValid,
    printStamps,
    withPrintCheck,
    withPrintMade,
    withPrintPlan,
    withoutPrintMade,
    type PrintJobId,
    type PrintPlan,
  } from "#lib/exam/examChecks";
  import type { StickerEntry } from "#lib/qr/stickerSheet";
  import { imposeBooklet } from "#lib/qr/booklet";
  import { pdfCollector } from "#lib/export/pdfCollector";
  import { examFileName, FILE_KIND, type ExamFileFields } from "#lib/export/fileName";
  import { printFileKey, stickersPerCopy, type PrintSettings } from "#lib/exam/printLayout";
  import type { ExamLayoutPatch } from "#lib/exam/saveExamLayout";
  import type { ExamPreviewStatus } from "#lib/components/exam/ExamPreviewPanel.svelte";
  import StickerSheetForm from "#lib/components/sharing/StickerSheetForm.svelte";
  import PrintSingleStudents from "#lib/components/exam/PrintSingleStudents.svelte";
  import PrintBookletOptions from "#lib/components/exam/PrintBookletOptions.svelte";
  import PrintJobRow from "#lib/components/exam/PrintJobRow.svelte";
  import { Alert, Button, Card, Icon, OptionTile, SaveStatus } from "#lib/components/ui";
  import { createAutosave } from "#lib/utils/autosave";
  import type { ExamRecord } from "#lib/db/schema";
  import { hasSeveralVersions, versionsOf } from "#lib/exam/versions";
  import { copyVersionOf, versionsInUse } from "#lib/exam/versionPrint";
  import { versionReady, type VersionSheets } from "#lib/exam/versionCompile";
  import type { ExamVersion } from "#lib/db/schema";

  /** The Print step (issue #212): the teacher picks how they print, the page lists the print jobs that follow, each with its readiness, its PDF and a "printed" tick that is only offered once that PDF exists for the current content. */
  interface Props {
    examId: string;
    /** The exam's fields for the file names. */
    exam: ExamFileFields;
    exerciseCount: number;
    /** The exam's students; null while loading. */
    entries: StickerEntry[] | null;
    entriesError: string;
    preview: ExamPreviewStatus | undefined;
    hasMc: boolean;
    /** Why personalised copies cannot be made, or null. */
    copiesUnavailable: string | null;
    /** The current task sheet (personalised copies are made from it). */
    loadExamPdf: () => Promise<Uint8Array>;
    downloadPdf: (variant: "angabe" | "loesung") => Promise<void>;
    /** Compiles the task sheet and, unless `solution: false`, the solution (the preview beside the plan shows them). */
    compile: ((opts?: { solution?: boolean }) => Promise<void>) | undefined;
    /** Reads the exam again before files are made. */
    refresh: () => Promise<void>;
    /** Fills the "create print files" button while a file is missing or outdated. */
    createFilled: boolean;
    /** The content stamp of the exam as this page read it; marks are only corrected while the sidebar knows the same state. */
    sourcesStamp: string;
    /** The exam's multi-sheet layout (issue #220): page codes, duplex or booklet, sticker box per sheet. */
    print: PrintSettings;
    /** Saves a print setting on the exam (the booklet offset); the look is set in the Layout step. */
    onPrintChange: (patch: ExamLayoutPatch) => Promise<void>;
    /** Out: what the preview shows, only the planned jobs (sheets while current, sticker or copies PDFs while made for the current content). */
    shown?: PrintPreviews;
    /** The task sheet or personalised copies were downloaded, made or ticked as printed: pins the answer-sheet layout (issue #239). */
    onPin?: (source: OmrPinSource, versionId?: string) => void;
    /** The pinned layouts, shown under the jobs. */
    pins?: Snippet;
    /** The exam's versions and how to get one version's current sheet (issues #339, #348); with several, personalised copies are made per student version. */
    versionPlan?: { exam: Pick<ExamRecord, "id" | "versions">; loadPdf: (versionId: string) => Promise<Uint8Array> };
    /** With several versions: each version's compile status, one version's current sheet, and compiling the versions that are not current (the plan's button calls it before making files). */
    versions?: {
      statuses: ReadonlyMap<string, VersionSheets>;
      loadSheet: (versionId: string, variant: "angabe" | "loesung") => Promise<Uint8Array>;
      compileMissing: () => Promise<void>;
    };
    /** The version the shown task sheet and solution are bound to; part of the made files' keys. */
    activeVersionId?: string;
    /** The plan makes print files ("create print files" or a job's own button): the page shows the files instead of one version. */
    onShowFiles?: () => void;
    class?: string;
  }

  let { examId, exam, exerciseCount, entries, entriesError, preview, hasMc, copiesUnavailable, loadExamPdf, downloadPdf, compile, refresh, createFilled, sourcesStamp, print, onPrintChange, shown = $bindable(), onPin, pins, versionPlan, versions, activeVersionId = "", onShowFiles, class: className = "" }: Props = $props();

  let cs = $derived($examChecksState && $examChecksState.examId === examId ? $examChecksState : null);
  let stamps = $derived(cs?.stamps ? printStamps(cs.stamps.content, cs.stamps.students, print) : null);
  let plan = $derived<PrintPlan>(cs?.checks.printPlan ?? DEFAULT_PRINT_PLAN);
  // Large-print students get their copies enlarged to A3 as a print job of its own (issue #265); the other copies never contain them.
  let jobs = $derived(printJobs(plan, print.mode, largePrintOf(entries ?? [])));
  let normalEntries = $derived(entries?.filter((e) => !e.largePrint));
  let largeEntries = $derived(entries?.filter((e) => e.largePrint));
  let busy = $state(false);
  let error = $state("");

  let pdfCurrent = $derived(preview?.pdf === "current");
  let solutionCurrent = $derived(preview?.solution === "current");
  let severalVersions = $derived(!!versionPlan && hasSeveralVersions(versionPlan.exam));
  let copiesOrder = $derived(plan.copiesOrder ?? "roster");
  // The shared sheets (stickers, copies of every version) carry no single version's label in their file names.
  let sharedExam = $derived<ExamFileFields>({ ...exam, versionLabel: null, versionDatum: null });
  // Several versions: the sheets are printed per version, each as often as it has students (all versions while no student is listed).
  let multi = $derived(severalVersions && !!versions && !!versionPlan);
  let sheetVersions = $derived.by<ExamVersion[]>(() => {
    if (!versionPlan) return [];
    return entries?.length ? versionsInUse(entries, versionPlan.exam) : versionsOf(versionPlan.exam);
  });
  let versionCounts = $derived.by(() => {
    const out = new Map<string, number>();
    if (!versionPlan) return out;
    const versionOf = copyVersionOf(versionPlan.exam);
    for (const e of entries ?? []) out.set(versionOf(e).id, (out.get(versionOf(e).id) ?? 0) + 1);
    return out;
  });
  const versionCurrent = (id: string, variant: "angabe" | "loesung") => versions?.statuses.get(id)?.[variant] === "current";
  let versionsReadyCount = $derived(versionPlan ? versionsOf(versionPlan.exam).filter((v) => versionReady(versions?.statuses.get(v.id), plan.solution)).length : 0);
  let booklet = $derived(print.layout === "booklet" ? (plan.booklet ?? "impose") : null);
  // How to print and fold.
  let howTo = $derived<"bookletImpose" | "bookletPrinter" | "duplex">(booklet === "impose" ? "bookletImpose" : booklet === "printer" ? "bookletPrinter" : "duplex");
  // Stickers per student follow the compiled sheet's page count when every sheet has a box.
  let pageCount = $state(0);
  let stickers = $derived(stickersPerCopy(print, pageCount));
  // Examance arranges the booklet: the task sheet is printed as imposed A3 sheets, so that is what the preview and the download show.
  let imposed = $derived(booklet === "impose");
  let studentCount = $derived(entries?.length ?? 0);

  // The made files a key, a pane or a download belongs to.
  type FileJob = "exam" | "solution" | "qr" | "copies" | "copiesA3";
  let filesState = $derived(stamps ? printFilesState(jobs.map(fileState)) : undefined);
  let missingJobs = $derived(jobs.filter((job) => fileState(job) !== "current").map((job) => $t(`exam.print.job.${job}`)));
  let readiness = $derived(
    printReadiness(
      { examId, files: filesState, missingJobs, exerciseCount, entries, entriesError, studentCount, multi, versionPlan: versionPlan?.exam, versionsReadyCount, preview, hasMc, mode: print.mode, copiesUnavailable },
      $t,
    ),
  );

  const levelIcon = { ok: faCircleCheck, warn: faTriangleExclamation, info: faCircleInfo };
  const levelClass = { ok: "text-success-fg", warn: "text-warning-fg", info: "text-muted" };

  /** The key a made file must carry to be current (layout, arranging, sticker count; the imposed sheet also the compiled sheet it came from). */
  function fileKey(job: FileJob): string {
    // Several versions: the combined sheets follow the content (every version's), the printed versions and the arranging.
    if (job === "solution" || (multi && job === "exam")) return `${job === "exam" ? printFileKey("exam", booklet, 0, "empty", print.bookletOffsetMm) : job}:${stamps?.exam ?? ""}:${sheetVersions.map((v) => v.id).join(",")}`;
    const key = printFileKey(job, booklet, stickers, "empty", print.bookletOffsetMm);
    if (job === "exam") return `${key}:${preview?.version ?? 0}:${activeVersionId}`;
    const stamped = `${key}:${stamps?.[job] ?? ""}`;
    if (job === "qr") return `${stamped}:${stickerChoice}`;
    return severalVersions ? `${stamped}:${copiesOrder}` : stamped;
  }

  /** Whether this page holds the job's PDF for the current content and print settings: the compiled sheets (the imposed A3 sheets for an Examance booklet), else the made file. */
  function inHand(job: PrintJobId): boolean {
    if (multi && (job === "exam" || job === "solution")) return sheetVersions.every((v) => versionCurrent(v.id, job === "exam" ? "angabe" : "loesung"));
    if (job === "solution") return solutionCurrent;
    if (job === "exam") return pdfCurrent && (!imposed || jobPdf.exam?.key === fileKey("exam"));
    return !!stamps && jobPdf[job]?.key === fileKey(job);
  }

  /** The last compile in this browser no longer matches. Never a reason to drop a stored mark: the cache also misses after an app update, an engine switch or a compile on another device. */
  function sheetStale(job: PrintJobId): boolean {
    if (job !== "exam" && job !== "solution") return false;
    const variant = job === "exam" ? "angabe" : "loesung";
    if (multi) return sheetVersions.some((v) => versions?.statuses.get(v.id)?.[variant] === "stale");
    return (job === "exam" ? preview?.pdf : preview?.solution) === "stale";
  }

  /** The file held here was made for the current content, but the print settings (sticker choice, count) changed since. */
  function outdated(job: PrintJobId): boolean {
    const file = jobPdf[job];
    if (!file || !stamps || file.key === fileKey(job)) return false;
    // One version's imposed sheet names the compile, not the content: only its print settings are compared.
    if (job === "exam" && !multi) return !file.key.startsWith(`${printFileKey("exam", booklet, stickers, "empty", print.bookletOffsetMm)}:`);
    return file.key.includes(`:${stamps[job]}`);
  }

  const marked = (job: PrintJobId) => !!stamps && printMadeValid(cs?.checks, job, stamps);

  function fileState(job: PrintJobId): PrintFileState {
    return printFileState({ inHand: inHand(job), outdated: outdated(job), marked: marked(job), hadOlder: sheetStale(job) || !!cs?.checks.printMade?.[job] || (!!stamps && printCheckChanged(cs?.checks, job, stamps)) });
  }

  /** Plan choices, ticks and print settings save at once; the card header shows the status (issue #228). */
  const autosave = createAutosave({ run: async () => {} });

  /** Each save builds from the checks the previous one stored (`saveExamChecks` queues them), so quick ticks are all kept. */
  // Queued saves overlap: `busy` holds until the last one ends.
  let savesInFlight = 0;
  async function save(base: StepChecks, update: (checks: StepChecks) => StepChecks): Promise<boolean> {
    savesInFlight++;
    busy = true;
    try {
      await autosave.track(saveExamChecks(examId, base, update));
      return true;
    } catch {
      return false; // Shown in the header's save status.
    } finally {
      savesInFlight--;
      busy = savesInFlight > 0;
    }
  }

  // The made sheets, sticker and copies PDFs, kept for their download; the page previews them.
  const files = createPrintFiles();
  let jobPdf = $derived(files.jobPdf);
  let extraSheet = $derived(files.extra);
  // What the sticker form is set to (stickers, keys, count, used labels): another choice means another file.
  let stickerChoice = $state("");
  let creators = $state<Partial<Record<PrintJobId, () => Promise<void>>>>({});

  let preparing = $state(false);

  // The extra-sheet card and the runs for single students (stickers for extra paper, a lost sticker, a spoiled copy).
  let singles = $state<ReturnType<typeof PrintSingleStudents>>();
  /** A QR job's students: the copies jobs keep large-print students apart. */
  function jobEntries(job: PrintJobId): StickerEntry[] | undefined {
    if (job === "copies") return normalEntries;
    if (job === "copiesA3") return largeEntries;
    return entries ?? undefined;
  }

  // The extra sheet (issue #228): no exam content and no "printed" tick, it is printed in stock; current while made for the chosen paper.
  let extraKey = $derived(printFileKey("extra", null, 0, print.paperStyle));
  let extraMade = $derived(extraSheet?.key === extraKey);

  async function makeExtraSheet() {
    const key = extraKey;
    const { pdfBytes } = await compileExtraSheet(print.paperStyle);
    files.keepExtra(pdfBytes, key);
  }

  const extraFileName = () => examFileName(exam, [FILE_KIND.extraSheet, print.paperStyle], "pdf");

  function downloadExtraSheet() {
    if (extraSheet) downloadBlob(new Blob([extraSheet.bytes as BlobPart], { type: "application/pdf" }), extraFileName());
  }

  /** The one action of the Print step: compiles what the plan prints (the solution only when it is printed; unchanged sources come from the compile cache), then makes the sticker or copies PDF unless the current one is still valid. */
  async function prepare() {
    if (preparing) return;
    preparing = true;
    error = "";
    marksFailed = "";
    onShowFiles?.();
    try {
      await refresh();
      await tick();
      if (multi && versions) {
        await versions.compileMissing();
        await tick();
      } else if (compile && (!pdfCurrent || (plan.solution && !solutionCurrent))) {
        await compile({ solution: plan.solution });
        // Lets the new preview status (current sheet, its version) reach this component before the files are made from it.
        await tick();
      }
      // The sticker count follows the sheet's pages; it must reach the sticker form before that makes its PDF.
      if (print.mode === "stickers" && print.stickerSpots !== "cover") {
        await countPages();
        await tick();
      }
      for (const job of jobs) {
        if (multi && (job === "exam" || job === "solution")) {
          if (jobPdf[job]?.key !== fileKey(job)) await combineVersions(job); // NOSONAR: one PDF at a time
        } else if (job === "exam" && imposed && jobPdf.exam?.key !== fileKey("exam")) await imposeSheet(); // NOSONAR: one PDF at a time
        if ((job === "qr" || job === "copies" || job === "copiesA3") && !inHand(job)) await creators[job]?.(); // NOSONAR: one PDF at a time
      }
      if (!extraMade) await makeExtraSheet();
      // The QR jobs record themselves; the sheets are recorded here, so the step knows that every file is made.
      for (const job of ["exam", "solution"] as const) if (jobs.includes(job) && inHand(job)) recordMade(job);
    } catch (e) {
      error = errorText(e);
    } finally {
      preparing = false;
    }
  }

  function keep(job: FileJob, pdf: Uint8Array, fileName: string, download?: SavedFile, key = fileKey(job)) {
    files.keep(job, pdf, fileName, key, download);
  }

  function gotPdf(job: "qr" | "copies" | "copiesA3", pdf: Uint8Array, fileName: string, download?: SavedFile) {
    keep(job, pdf, fileName, download);
    onShowFiles?.();
    recordMade(job);
    if (job !== "qr") pinCopies("download");
  }

  /** Personalised copies print every version their students write: each of those layouts is pinned. */
  function pinCopies(source: OmrPinSource) {
    if (!versionPlan || !severalVersions) return onPin?.(source);
    for (const v of versionsInUse(entries ?? [], versionPlan.exam)) onPin?.(source, v.id);
  }

  /** One A3 booklet of the current task sheet, printed as often as needed (a booklet needs a multiple of 4 pages; filler pages or blanks pad it). */
  async function imposeSheet() {
    // Keyed by the sheet it starts from: showing another version meanwhile must not label this one as current.
    const key = fileKey("exam");
    const pdf = await loadExamPdf();
    const lib = await import("pdf-lib");
    const pages = (await lib.PDFDocument.load(pdf)).getPageCount();
    keep("exam", await imposeBooklet(pdf, pages, print.bookletOffsetMm), examFileName(exam, [FILE_KIND.booklet], "pdf"), undefined, key);
  }

  /** Several versions: every printed version's current sheet once, in version order (imposed for a booklet Examance arranges), so the files view shows all of them. */
  async function combineVersions(job: "exam" | "solution") {
    if (!versions) return;
    const key = fileKey(job);
    const examKind = imposed ? FILE_KIND.booklet : FILE_KIND.exam;
    const fileName = examFileName(sharedExam, [job === "solution" ? FILE_KIND.solution : examKind], "pdf");
    const lib = await import("pdf-lib");
    const out = await pdfCollector(fileName, true);
    for (const v of sheetVersions) {
      const pdf = await versions.loadSheet(v.id, job === "exam" ? "angabe" : "loesung"); // NOSONAR: one version at a time, in order
      await out.add(job === "exam" && imposed ? await imposeBooklet(pdf, (await lib.PDFDocument.load(pdf)).getPageCount(), print.bookletOffsetMm) : pdf); // NOSONAR: as above
    }
    keep(job, await out.save(), fileName, undefined, key);
  }

  async function countPages() {
    try {
      const pdf = await loadExamPdf();
      pageCount = (await (await import("pdf-lib")).PDFDocument.load(pdf)).getPageCount();
    } catch {
      pageCount = 0;
    }
  }

  /** Files live only in this visit: one made earlier is made again before it is downloaded. */
  async function ensured(isReady: () => boolean): Promise<boolean> {
    if (!isReady()) await prepare();
    return isReady();
  }

  async function downloadJob(job: PrintJobId) {
    if (!(await ensured(() => inHand(job)))) return;
    const made = jobPdf[job];
    if (!made) return;
    const file = made.download ?? { bytes: made.bytes, fileName: made.fileName, type: "application/pdf" };
    downloadBlob(new Blob([file.bytes as BlobPart], { type: file.type }), file.fileName);
    if (job === "exam") onPin?.("download");
    else if (job === "copies" || job === "copiesA3") pinCopies("download");
  }

  /** One version's current task sheet (imposed as A3 sheets for a booklet Examance arranges) or solution, named with its label. */
  async function downloadVersionSheet(version: ExamVersion, job: "exam" | "solution") {
    if (!versions || !(await ensured(() => versionCurrent(version.id, job === "exam" ? "angabe" : "loesung")))) return;
    error = "";
    try {
      const pdf = await versions.loadSheet(version.id, job === "exam" ? "angabe" : "loesung");
      const named: ExamFileFields = { ...exam, versionLabel: version.label, versionDatum: version.datum ?? null };
      if (job === "exam" && imposed) {
        const pages = (await (await import("pdf-lib")).PDFDocument.load(pdf)).getPageCount();
        downloadBlob(new Blob([(await imposeBooklet(pdf, pages, print.bookletOffsetMm)) as BlobPart], { type: "application/pdf" }), examFileName(named, [FILE_KIND.booklet], "pdf"));
      } else {
        downloadBlob(new Blob([pdf as BlobPart], { type: "application/pdf" }), examFileName(named, [job === "exam" ? FILE_KIND.exam : FILE_KIND.solution], "pdf"));
      }
      if (job === "exam") onPin?.("download", version.id);
    } catch (e) {
      error = errorText(e);
    }
  }

  /** The plain task sheet or solution; for a booklet Examance arranges, the imposed A3 sheets the preview shows. */
  async function downloadSheet(job: "exam" | "solution") {
    if (job === "exam" && imposed) return downloadJob("exam");
    if (!(await ensured(() => inHand(job)))) return;
    await downloadPdf(job === "exam" ? "angabe" : "loesung");
    if (job === "exam") onPin?.("download");
  }

  onDestroy(() => files.dispose());

  const setPlan = (patch: Partial<PrintPlan>) => cs && save(cs.checks, (c) => withPrintPlan(c, { ...(c.printPlan ?? DEFAULT_PRINT_PLAN), ...patch }));
  let saving = $state(false);
  async function change(patch: ExamLayoutPatch) {
    saving = true;
    try {
      await autosave.track(onPrintChange(patch));
    } catch {
      // Shown in the header's save status.
    } finally {
      saving = false;
    }
  }
  const setTick = (job: PrintJobId, on: boolean) => {
    if (!cs || !stamps) return;
    if (on && job === "exam") onPin?.("printed");
    else if (on && (job === "copies" || job === "copiesA3")) pinCopies("printed");
    const stamp = on ? stamps[job] : null;
    return save(cs.checks, (c) => withPrintCheck(c, job, stamp));
  };
  const recordMade = (job: PrintJobId) => {
    if (cs && stamps && !printMadeValid(cs.checks, job, stamps)) {
      const stamp = stamps[job];
      void save(cs.checks, (c) => withPrintMade(c, job, stamp));
    }
  };

  // The sidebar only reads the stored marks, so they follow what this page sees: a sheet compiled elsewhere on this page counts as made, a file made here with other print settings no longer does. A failed save is not repeated by itself.
  let marksFailed = "";
  $effect.pre(() => {
    if (!cs?.stamps || !stamps || cs.stamps.content !== sourcesStamp || preparing || saving || busy || preview?.busy) return;
    const drop = jobs.filter((job) => outdated(job) && marked(job));
    const add = jobs.filter((job) => inHand(job) && !marked(job));
    const { checks } = cs;
    const now = stamps;
    const wanted = JSON.stringify([drop, add, now]);
    if (!drop.length && !add.length) return;
    untrack(() => {
      if (wanted === marksFailed) return;
      void save(checks, (c) => add.reduce((next, job) => withPrintMade(next, job, now[job]), withoutPrintMade(c, drop))).then((ok) => {
        if (!ok) marksFailed = wanted;
      });
    });
  });
  // Every newly shown task sheet is counted once (the sticker count follows it); an outdated sheet is not.
  let countedFor = -1;
  $effect.pre(() => {
    const want = print.mode === "stickers" && print.stickerSpots !== "cover" && pdfCurrent;
    const at = preview?.version ?? 0;
    untrack(() => {
      if (!want || countedFor === at) return;
      countedFor = at;
      void countPages();
    });
  });
  // The preview shows only what the plan prints, and only while it fits the current content.
  $effect.pre(() => {
    // Several versions: the combined sheets while every printed version is current; one version: the imposed sheet of the current task sheet.
    const ready = (job: FileJob) => {
      if (multi && (job === "exam" || job === "solution")) return inHand(job) && jobPdf[job]?.key === fileKey(job);
      return job === "exam" ? pdfCurrent && jobPdf.exam?.key === fileKey("exam") : inHand(job);
    };
    const madeJobs = (["exam", "solution", "qr", "copies", "copiesA3"] as const).filter((job) => jobPdf[job]?.url && jobs.includes(job) && ready(job));
    const next: PrintPreviews = {
      angabe: !multi && jobs.includes("exam") && !imposed,
      loesung: !multi && jobs.includes("solution"),
      imposed,
      jobs: {
        ...Object.fromEntries(madeJobs.map((job) => [job, jobPdf[job]?.url])),
        ...(extraMade && extraSheet ? { extra: extraSheet.url } : {}),
      },
      fileNames: {
        ...Object.fromEntries(madeJobs.map((job) => [job, jobPdf[job]?.fileName])),
        ...(extraMade && extraSheet ? { extra: extraFileName() } : {}),
      },
    };
    untrack(() => (shown = next));
  });
  // One version and Examance arranges the booklet: the sheet is imposed as soon as it is current (local, no compile), so the preview shows it at once.
  let imposingFor = "";
  $effect.pre(() => {
    const want = !multi && imposed && pdfCurrent && jobs.includes("exam") ? fileKey("exam") : "";
    const have = jobPdf.exam?.key;
    untrack(() => {
      if (!want || want === have || imposingFor === want) return;
      imposingFor = want;
      imposeSheet()
        .catch((e) => (error = errorText(e)))
        .finally(() => {
          if (imposingFor === want) imposingFor = "";
        });
    });
  });
</script>

<div class="flex min-w-0 flex-col gap-4 {className}">
  <Card>
    <div class="mb-3 flex items-center gap-2">
      <h2 class="m-0 text-lg font-semibold text-content">{$t("exam.print.planTitle")}</h2>
      <InfoTip text={$t("exam.print.planIntro")} />
      <SaveStatus status={$autosave} class="ml-auto" />
    </div>
    <!-- Two columns where the card is wide: the choices that shape the files on the left, the rest and the readiness on the right. -->
    <div class="@container">
      <div class="grid grid-cols-1 gap-x-6 gap-y-4 @3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <fieldset class="m-0 flex min-w-0 flex-col gap-3 border-0 p-0" disabled={busy || saving || !cs}>
          <legend class="sr-only">{$t("exam.print.planTitle")}</legend>
          <!-- The look of the copies (stickers or personalised, duplex or booklet, sticker spots) is chosen in the Layout step (issue #272); here only how to print. -->
          <p class="m-0 flex flex-wrap items-baseline gap-x-2 text-sm text-content">
            <span>{$t("exam.print.formSummary", { mode: $t(print.mode === "copies" ? "exam.print.modeCopies" : "exam.print.modeStickers"), layout: $t(print.layout === "booklet" ? "exam.print.booklet.label" : "exam.print.duplex"), spots: print.mode === "stickers" ? `, ${$t(`exam.print.spots.${print.stickerSpots}`)}` : "" })}</span>
            <a href={examStepHref(examId, "layout")} class="link text-xs">{$t("exam.print.changeInLayout")}</a>
          </p>

          {#if severalVersions && print.mode === "copies"}
            <div class="flex flex-col gap-2" role="radiogroup" aria-labelledby="print-order-label">
              <SectionHeading id="print-order-label" label={$t("versions.print.order.legend")} info={$t("versions.print.order.info")} />
              <div class="@container">
                <div class="grid grid-cols-1 gap-2 @xs:grid-cols-2">
                  <OptionTile compact name="print-copies-order" value="roster" checked={copiesOrder === "roster"} icon={faUser} title={$t("versions.print.order.roster")} text={$t("versions.print.order.rosterText")} onchange={() => setPlan({ copiesOrder: "roster" })} />
                  <OptionTile compact name="print-copies-order" value="perVersion" checked={copiesOrder === "perVersion"} icon={faLayerGroup} title={$t("versions.print.order.perVersion")} text={$t("versions.print.order.perVersionText")} onchange={() => setPlan({ copiesOrder: "perVersion" })} />
                </div>
              </div>
            </div>
          {/if}

          {#if booklet}
            <PrintBookletOptions {booklet} offsetMm={print.bookletOffsetMm} onBooklet={(next) => setPlan({ booklet: next })} onOffset={(mm) => change({ bookletOffsetMm: mm })} />
          {/if}
        </fieldset>

        <div class="flex min-w-0 flex-col gap-3">

          <OptionTile type="checkbox" compact checked={plan.solution} disabled={busy || saving || !cs} icon={faKey} title={$t("exam.print.withSolution")} text={$t("exam.print.withSolutionText")} onToggle={(on) => setPlan({ solution: on })} />
          <p class="m-0 flex items-start gap-2 rounded-md bg-surface-sunken p-2 text-sm text-content">
            <Icon icon={faPrint} class="mt-0.5 shrink-0 text-muted" />{$t(`exam.print.howTo.${howTo}`)}
          </p>
          <section class="flex min-w-0 flex-col gap-2" aria-labelledby="print-ready-title">
            <h3 id="print-ready-title" class="m-0 text-xs font-semibold tracking-wide text-muted uppercase">{$t("exam.print.ready.title")}</h3>
            <ul class="m-0 flex list-none flex-col gap-1.5 p-0 text-sm">
              {#each readiness as row (row.text)}
                <li class="flex items-start gap-2">
                  <Icon icon={levelIcon[row.level]} class="mt-0.5 w-4 shrink-0 {levelClass[row.level]}" />
                  {#if row.href}<a href={row.href} class="text-content">{row.text}</a>{:else}<span>{row.text}</span>{/if}
                </li>
              {/each}
            </ul>
          </section>
          <Button class="self-start" variant={createFilled ? "solid" : "outlined"} icon={faArrowsRotate} loading={preparing || !!preview?.busy} disabled={preparing || saving || !!preview?.busy || !compile} onClick={prepare}>{$t(multi ? "versions.print.table.prepare" : "exam.print.prepare")}</Button>
        </div>
      </div>
    </div>
    {#if !cs || !stamps}<Alert severity="info" class="mt-4">{$t("exam.print.unavailable")}</Alert>{/if}
    {#if error}<Alert severity="danger" class="mt-4">{error}</Alert>{/if}
  </Card>

  <!-- Every job works the same way: header with its icon actions (make or refresh, download), options, then the "printed" tick (issue #212). -->
  <ol class="m-0 flex list-none flex-col gap-3 p-0">
    {#each jobs as job, i (job)}
      {@const valid = !!stamps && printCheckValid(cs?.checks, job, stamps)}
      {@const available = fileState(job) === "current"}
      <PrintJobRow
        {job}
        index={i + 1}
        {available}
        making={preparing || !!preview?.busy}
        {valid}
        changed={!!stamps && printCheckChanged(cs?.checks, job, stamps)}
        canTick={valid || available}
        hasStamps={!!stamps}
        printedAt={cs?.checks.print?.[job]?.at ?? ""}
        {busy}
        {studentCount}
        {multi}
        {sheetVersions}
        {versionCounts}
        {versionCurrent}
        {entries}
        list={jobEntries(job)}
        {copiesUnavailable}
        {examId}
        {sharedExam}
        {loadExamPdf}
        versionPlan={versionPlan && severalVersions ? { exam: versionPlan.exam, order: copiesOrder, loadPdf: versionPlan.loadPdf } : undefined}
        booklet={job === "copies" ? booklet : null}
        bookletOffsetMm={print.bookletOffsetMm}
        {stickers}
        bind:create={creators[job]}
        onChoice={(choice) => (stickerChoice = choice)}
        onDownloadSheet={downloadSheet}
        onDownload={() => downloadJob(job)}
        onDownloadVersion={downloadVersionSheet}
        onSingle={(list) => singles?.open(job === "copies" || job === "copiesA3" ? job : "qr", list)}
        onPdf={(pdf, fileName, download) => gotPdf(job === "copies" || job === "copiesA3" ? job : "qr", pdf, fileName, download)}
        onTick={(on) => setTick(job, on)}
      />
    {/each}
    <PrintSingleStudents
      bind:this={singles}
      {examId}
      exam={sharedExam}
      {entries}
      paperStyle={print.paperStyle}
      {extraMade}
      onDownloadExtra={downloadExtraSheet}
      {busy}
      {copiesUnavailable}
      {loadExamPdf}
      versionPlan={versionPlan && severalVersions ? { exam: versionPlan.exam, order: copiesOrder, loadPdf: versionPlan.loadPdf } : undefined}
      {booklet}
      bookletOffsetMm={print.bookletOffsetMm}
      {stickers}
    />
  </ol>
  {@render pins?.()}
</div>

