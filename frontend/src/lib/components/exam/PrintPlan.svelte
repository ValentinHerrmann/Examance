<script lang="ts" module>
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
  import { faArrowsRotate, faCircleCheck, faCircleInfo, faKey, faLayerGroup, faNoteSticky, faPrint, faTriangleExclamation, faUser, faWandMagicSparkles } from "@fortawesome/free-solid-svg-icons";
  import { downloadBlob } from "#lib/utils/download";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import SectionHeading from "#lib/components/help/SectionHeading.svelte";
  import { t, translate } from "#lib/i18n";
  import { compileExtraSheet } from "#lib/exam/examPreview";
  import { fmt } from "#lib/utils/format";
  import { contentHref, studentsHref } from "#lib/utils/links";
  import { examStepHref } from "#lib/components/layout/examNavItems";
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
    type PrintJobId,
    type PrintPlan,
  } from "#lib/exam/examChecks";
  import type { StickerEntry } from "#lib/qr/stickerSheet";
  import { bookletTestSheet, imposeBooklet } from "#lib/qr/booklet";
  import { slug } from "#lib/export/zip";
  import { pdfCollector } from "#lib/export/pdfCollector";
  import { examFileName, FILE_KIND, type ExamFileFields } from "#lib/export/fileName";
  import { clampBookletOffset, MAX_BOOKLET_OFFSET, printFileKey, stickersPerCopy, type PrintSettings } from "#lib/exam/printLayout";
  import type { ExamLayoutPatch } from "#lib/exam/saveExamLayout";
  import type { ExamPreviewStatus } from "#lib/components/exam/ExamPreviewPanel.svelte";
  import StickerSheetForm from "#lib/components/sharing/StickerSheetForm.svelte";
  import StickerSheetDialog from "#lib/components/sharing/StickerSheetDialog.svelte";
  import { Alert, Badge, Button, Card, Checkbox, Field, Icon, OptionTile, SaveStatus, actionIcons, controlClass, controlCompactClass } from "#lib/components/ui";
  import { createAutosave } from "#lib/utils/autosave";
  import type { ExamRecord } from "#lib/db/schema";
  import { hasSeveralVersions, versionsOf } from "#lib/exam/versions";
  import { copyVersionOf, unplannedStudents, versionsInUse } from "#lib/exam/versionPrint";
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

  let { examId, exam, exerciseCount, entries, entriesError, preview, hasMc, copiesUnavailable, loadExamPdf, downloadPdf, compile, print, onPrintChange, shown = $bindable(), onPin, pins, versionPlan, versions, activeVersionId = "", onShowFiles, class: className = "" }: Props = $props();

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

  type Level = "ok" | "warn" | "info";
  // The made files a key, a pane or a download belongs to.
  type FileJob = "exam" | "solution" | "qr" | "copies" | "copiesA3";
  let readiness = $derived.by(() => {
    const rows: { level: Level; text: string; href?: string }[] = [];
    rows.push(exerciseCount > 0 ? { level: "ok", text: $t("exam.print.ready.exercises", { count: exerciseCount }) } : { level: "warn", text: $t("exam.print.ready.noExercises"), href: contentHref(examId) });
    if (entriesError) rows.push({ level: "warn", text: $t("exam.print.ready.studentsFailed") });
    else if (entries) rows.push(studentCount > 0 ? { level: "ok", text: $t("exam.print.ready.students", { count: studentCount }) } : { level: "warn", text: $t("exam.print.ready.noStudents"), href: studentsHref(examId) });
    if (multi && versionPlan) {
      const total = versionsOf(versionPlan.exam).length;
      rows.push({ level: versionsReadyCount === total ? "ok" : "warn", text: $t("versions.print.table.ready", { ready: versionsReadyCount, count: total }) });
    }
    if (preview && !multi) {
      rows.push(preview.pdf === "current" ? { level: "ok", text: preview.timing ? `${$t("exam.print.ready.pdfCurrent")} (${preview.timing})` : $t("exam.print.ready.pdfCurrent") } : { level: preview.pdf === "stale" ? "warn" : "info", text: $t(preview.pdf === "stale" ? "exam.print.ready.pdfStale" : "exam.print.ready.pdfNone") });
    }
    if (preview && hasMc) {
      const omr = { ready: "omrReady", stale: "omrStale", none: "omrNone", checking: "omrChecking" } as const;
      const omrLevel = { ready: "ok", stale: "warn", none: "info", checking: "info" } as const;
      rows.push({ level: omrLevel[preview.omr], text: $t(`exam.print.ready.${omr[preview.omr]}`) });
    }
    if (print.mode === "copies" && copiesUnavailable) rows.push({ level: "warn", text: copiesUnavailable });
    const unplanned = print.mode === "copies" && entries && versionPlan ? unplannedStudents(entries, versionPlan.exam) : [];
    if (unplanned.length) rows.push({ level: "warn", text: $t("versions.print.unplanned", { names: unplanned.join(", ") }), href: studentsHref(examId) });
    return rows;
  });
  const levelIcon = { ok: faCircleCheck, warn: faTriangleExclamation, info: faCircleInfo };
  const levelClass = { ok: "text-success-fg", warn: "text-warning-fg", info: "text-muted" };

  /** The key a made file must carry to be current (layout, arranging, sticker count; the imposed sheet also the compiled sheet it came from). */
  function fileKey(job: FileJob): string {
    // Several versions: the combined sheets follow the content (every version's), the printed versions and the arranging.
    if (job === "solution" || (multi && job === "exam")) return `${job === "exam" ? printFileKey("exam", booklet, 0, "empty", print.bookletOffsetMm) : job}:${stamps?.exam ?? ""}:${sheetVersions.map((v) => v.id).join(",")}`;
    const key = printFileKey(job, booklet, stickers, "empty", print.bookletOffsetMm);
    if (job === "exam") return `${key}:${preview?.version ?? 0}:${activeVersionId}`;
    return severalVersions && (job === "copies" || job === "copiesA3") ? `${key}:${copiesOrder}` : key;
  }

  /** Whether the job's PDF exists for the current content and print settings: the compiled preview for the sheets (the imposed A3 sheets for an Examance booklet), a made PDF for the QR jobs. */
  function made(job: PrintJobId): boolean {
    if (multi && (job === "exam" || job === "solution")) return sheetVersions.every((v) => versionCurrent(v.id, job === "exam" ? "angabe" : "loesung"));
    if (job === "solution") return solutionCurrent;
    if (job === "exam") return pdfCurrent && (!imposed || jobPdf.exam?.key === fileKey("exam"));
    // A file made in this visit must also match the print settings; one made before (only its stamp is stored) counts by the stamp.
    const file = jobPdf[job];
    return !!stamps && printMadeValid(cs?.checks, job, stamps) && (!file || file.key === fileKey(job));
  }

  /** Plan choices, ticks and print settings save at once; the card header shows the status (issue #228). */
  const autosave = createAutosave({ run: async () => {} });

  /** Each save builds from the checks the previous one stored (`saveExamChecks` queues them), so quick ticks are all kept. */
  // Queued saves overlap: `busy` holds until the last one ends.
  let savesInFlight = 0;
  async function save(base: StepChecks, update: (checks: StepChecks) => StepChecks) {
    savesInFlight++;
    busy = true;
    try {
      await autosave.track(saveExamChecks(examId, base, update));
    } catch {
      // Shown in the header's save status.
    } finally {
      savesInFlight--;
      busy = savesInFlight > 0;
    }
  }

  // The made sticker or copies PDF, kept for its download; the page previews it.
  type SavedFile = { bytes: Uint8Array; fileName: string; type: string };
  let jobPdf = $state.raw<Partial<Record<PrintJobId, { url: string; bytes: Uint8Array; fileName: string; key: string; download?: SavedFile }>>>({});
  let creators = $state<Partial<Record<PrintJobId, () => Promise<void>>>>({});

  let preparing = $state(false);

  // Stickers or copies for chosen students (extra paper, a lost sticker, a spoiled copy): a dialog that downloads itself, so the full-set files and ticks stay valid.
  let single = $state<"extra" | "qr" | "copies" | "copiesA3" | null>(null);
  // The copies jobs keep large-print students apart, as their inline forms do.
  let singleEntries = $derived.by(() => {
    if (single === "copies") return normalEntries;
    if (single === "copiesA3") return largeEntries;
    return entries ?? undefined;
  });

  // The extra sheet (issue #228): no exam content and no "printed" tick, it is printed in stock; current while made for the chosen paper.
  let extraSheet = $state.raw<{ url: string; bytes: Uint8Array; key: string } | null>(null);
  let extraKey = $derived(printFileKey("extra", null, 0, print.paperStyle));
  let extraMade = $derived(extraSheet?.key === extraKey);

  async function makeExtraSheet() {
    const key = extraKey;
    const { pdfBytes } = await compileExtraSheet(print.paperStyle);
    if (extraSheet) URL.revokeObjectURL(extraSheet.url);
    extraSheet = { url: URL.createObjectURL(new Blob([pdfBytes as BlobPart], { type: "application/pdf" })), bytes: pdfBytes, key };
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
    onShowFiles?.();
    try {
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
        if ((job === "qr" || job === "copies" || job === "copiesA3") && !(made(job) && jobPdf[job])) await creators[job]?.(); // NOSONAR: one PDF at a time
      }
      if (!extraMade) await makeExtraSheet();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      preparing = false;
    }
  }

  function keep(job: FileJob, pdf: Uint8Array, fileName: string, download?: SavedFile, key = fileKey(job)) {
    const old = jobPdf[job];
    if (old) URL.revokeObjectURL(old.url);
    const url = URL.createObjectURL(new Blob([pdf as BlobPart], { type: "application/pdf" }));
    jobPdf = { ...jobPdf, [job]: { url, bytes: pdf, fileName, key, download } };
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

  function downloadJob(job: PrintJobId) {
    const made = jobPdf[job];
    if (!made) return;
    const file = made.download ?? { bytes: made.bytes, fileName: made.fileName, type: "application/pdf" };
    downloadBlob(new Blob([file.bytes as BlobPart], { type: file.type }), file.fileName);
    if (job === "exam") onPin?.("download");
    else if (job === "copies" || job === "copiesA3") pinCopies("download");
  }

  /** One version's current task sheet (imposed as A3 sheets for a booklet Examance arranges) or solution, named with its label. */
  async function downloadVersionSheet(version: ExamVersion, job: "exam" | "solution") {
    if (!versions) return;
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
      error = e instanceof Error ? e.message : String(e);
    }
  }

  /** The plain task sheet or solution; for a booklet Examance arranges, the imposed A3 sheets the preview shows. */
  async function downloadSheet(job: "exam" | "solution") {
    if (job === "exam" && imposed) return downloadJob("exam");
    await downloadPdf(job === "exam" ? "angabe" : "loesung");
    if (job === "exam") onPin?.("download");
  }

  onDestroy(() => {
    for (const made of Object.values(jobPdf)) if (made) URL.revokeObjectURL(made.url);
    if (extraSheet) URL.revokeObjectURL(extraSheet.url);
  });

  let testing = $state(false);
  /** The two-sided A3 sheet that shows how far off-centre the printer prints (`bookletTestSheet`). */
  async function downloadTestSheet() {
    testing = true;
    try {
      const pdf = await bookletTestSheet({
        title: translate("exam.print.booklet.testTitle"),
        steps: [translate("exam.print.booklet.testStep1"), translate("exam.print.booklet.testStep2"), translate("exam.print.booklet.testStep3")],
        front: translate("exam.print.booklet.testFront"),
        back: translate("exam.print.booklet.testBack"),
      });
      downloadBlob(new Blob([pdf as BlobPart], { type: "application/pdf" }), `${slug(translate("exam.print.booklet.testTitle"))}.pdf`);
    } finally {
      testing = false;
    }
  }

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
      if (multi && (job === "exam" || job === "solution")) return made(job) && jobPdf[job]?.key === fileKey(job);
      return job === "exam" ? pdfCurrent && jobPdf.exam?.key === fileKey("exam") : made(job);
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
        .catch((e) => (error = e instanceof Error ? e.message : String(e)))
        .finally(() => {
          if (imposingFor === want) imposingFor = "";
        });
    });
  });
</script>

<div class="flex min-w-0 flex-col gap-4 {className}">
  <Card>
    <div class="mb-3 flex items-center gap-2">
      <h2 class="m-0 text-base font-semibold text-content">{$t("exam.print.planTitle")}</h2>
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
            <div class="flex flex-col gap-2" role="radiogroup" aria-labelledby="print-booklet-label">
              <SectionHeading id="print-booklet-label" label={$t("exam.print.booklet.legend")} info={$t("exam.print.booklet.info")} />
              <div class="@container">
                <div class="grid grid-cols-1 gap-2 @xs:grid-cols-2">
                  <OptionTile compact name="print-booklet" value="impose" checked={booklet === "impose"} icon={faWandMagicSparkles} title={$t("exam.print.booklet.impose")} text={$t("exam.print.booklet.imposeText")} onchange={() => setPlan({ booklet: "impose" })} />
                  <OptionTile compact name="print-booklet" value="printer" checked={booklet === "printer"} icon={faPrint} title={$t("exam.print.booklet.printer")} text={$t("exam.print.booklet.printerText")} onchange={() => setPlan({ booklet: "printer" })} />
                </div>
              </div>
            </div>
            {#if booklet === "impose"}
              <!-- A printer that prints off-centre moves the fold away from the paper's middle; the shift puts it back (issue #228). -->
              <div class="flex flex-wrap items-end gap-2">
                <Field compact label={$t("exam.print.booklet.offset")} forId="print-booklet-offset" info={$t("exam.print.booklet.offsetInfo")} class="w-40">
                  <input
                    id="print-booklet-offset"
                    type="number"
                    min={-MAX_BOOKLET_OFFSET}
                    max={MAX_BOOKLET_OFFSET}
                    step="0.5"
                    value={print.bookletOffsetMm}
                    onchange={(e) => {
                      const next = clampBookletOffset(e.currentTarget.value);
                      e.currentTarget.value = String(next);
                      if (next !== print.bookletOffsetMm) void change({ bookletOffsetMm: next });
                    }}
                    class="{controlClass} {controlCompactClass}"
                  />
                </Field>
                <Button size="sm" variant="outlined" severity="secondary" icon={actionIcons.download} loading={testing} disabled={testing} onClick={downloadTestSheet}>{$t("exam.print.booklet.testSheet")}</Button>
              </div>
            {/if}
          {/if}
        </fieldset>

        <div class="flex min-w-0 flex-col gap-3">

          <OptionTile type="checkbox" compact checked={plan.solution} disabled={busy || saving || !cs} icon={faKey} title={$t("exam.print.withSolution")} text={$t("exam.print.withSolutionText")} onToggle={(on) => setPlan({ solution: on })} />
          <p class="m-0 flex items-start gap-2 rounded-md bg-surface-sunken p-2 text-sm text-content">
            <Icon icon={faPrint} class="mt-0.5 shrink-0 text-muted" />{$t(`exam.print.howTo.${howTo}`)}
          </p>
          <Button class="self-start" icon={faArrowsRotate} loading={preparing || !!preview?.busy} disabled={preparing || saving || !!preview?.busy || !compile} onClick={prepare}>{$t(multi ? "versions.print.table.prepare" : "exam.print.prepare")}</Button>

          <section class="mt-1 flex min-w-0 flex-col gap-2" aria-labelledby="print-ready-title">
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
      {@const changed = !!stamps && printCheckChanged(cs?.checks, job, stamps)}
      {@const canTick = valid || made(job)}
      {@const sheet = job === "exam" || job === "solution"}
      <li class="flex min-w-0 flex-col gap-3 rounded-xl border bg-surface-raised p-4 {valid ? 'border-success' : 'border-line'}">
        <div class="flex items-start justify-between gap-3">
          <div class="min-w-0 flex-1">
            <h3 class="m-0 text-base font-semibold"><span class="me-1.5 text-muted tabular-nums">{i + 1}.</span>{$t(`exam.print.job.${job}`)}</h3>
            <p class="m-0 mt-0.5 text-sm text-muted">
              {#if job === "exam"}{studentCount > 0 ? $t("exam.print.job.examHint", { count: studentCount }) : $t("exam.print.job.examHintNoCount")}{:else}{$t(`exam.print.job.${job}Hint`)}{/if}
            </p>
          </div>
          <div class="flex shrink-0 items-center gap-1">
            {#if sheet && multi}
              <!-- Per version below. -->
            {:else if sheet}
              <Button size="sm" variant="outlined" severity="secondary" iconOnly icon={actionIcons.download} disabled={!made(job)} ariaLabel={$t("exam.print.job.download")} title={$t("exam.print.job.download")} onClick={() => downloadSheet(job === "exam" ? "exam" : "solution")} />
            {:else}
              {#if entries?.length && !((job === "copies" || job === "copiesA3") && copiesUnavailable)}
                <Button size="sm" variant="outlined" severity="secondary" icon={faUser} disabled={busy} onClick={() => (single = job === "copies" || job === "copiesA3" ? job : "qr")}>{$t("exam.print.job.single")}</Button>
              {/if}
              <Button size="sm" variant="outlined" severity="secondary" iconOnly icon={actionIcons.download} disabled={!jobPdf[job]} ariaLabel={$t("exam.print.job.download")} title={$t("exam.print.job.download")} onClick={() => downloadJob(job)} />
            {/if}
          </div>
        </div>

        {#if sheet && multi}
          <ul class="m-0 flex list-none flex-wrap gap-2 p-0" aria-label={$t("versions.print.table.perVersion")}>
            {#each sheetVersions as v (v.id)}
              {@const variant = job === "exam" ? "angabe" : "loesung"}
              <li>
                <Button size="sm" variant="outlined" severity="secondary" icon={actionIcons.download} disabled={!versionCurrent(v.id, variant)} title={versionCurrent(v.id, variant) ? undefined : $t("versions.print.table.compileFirst", { label: v.label })} onClick={() => downloadVersionSheet(v, job === "exam" ? "exam" : "solution")}>
                  {job === "exam" && versionCounts.get(v.id) ? $t("versions.print.table.copies", { label: v.label, count: versionCounts.get(v.id) ?? 0 }) : v.label}
                </Button>
              </li>
            {/each}
          </ul>
        {/if}

        {#if !sheet}
          {#if (job === "copies" || job === "copiesA3") && copiesUnavailable}
            <p class="m-0 text-sm text-warning-fg">{copiesUnavailable}</p>
          {:else if entries}
            <StickerSheetForm
              {examId}
              exam={sharedExam}
              entries={job === "copies" ? normalEntries : job === "copiesA3" ? largeEntries : entries}
              output={job === "qr" ? "stickers" : "copies"}
              largePrint={job === "copiesA3"}
              loadExamPdf={job === "qr" ? undefined : loadExamPdf}
              versionPlan={versionPlan && severalVersions && job !== "qr" ? { exam: versionPlan.exam, order: copiesOrder, loadPdf: versionPlan.loadPdf } : undefined}
              booklet={job === "copies" ? booklet : null}
              bookletOffsetMm={print.bookletOffsetMm}
              stickersPerStudent={stickers}
              bind:create={creators[job]}
              onPdf={(pdf, _kind, fileName, download) => gotPdf(job === "copies" || job === "copiesA3" ? job : "qr", pdf, fileName, download)}
            />
          {/if}
        {/if}

        <div class="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3">
          <Checkbox checked={valid} disabled={busy || !stamps || !canTick} onChange={(on) => setTick(job, on)} label={$t("exam.print.job.printed")} />
          {#if valid}
            <Badge size="xs" severity="success">{$t("exam.print.job.printedAt", { date: $fmt.dateTime(cs?.checks.print?.[job]?.at ?? "") })}</Badge>
          {:else if changed}
            <span class="text-xs text-warning-fg">{$t("exam.print.job.changed")}</span>
          {:else if !canTick}
            <span class="text-xs text-muted">{$t("exam.print.job.needsPdf")}</span>
          {/if}
        </div>
      </li>
    {/each}
    <li class="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface-raised p-4">
      <div class="flex items-start justify-between gap-3">
        <div class="min-w-0 flex-1">
          <h3 class="m-0 flex items-center gap-1.5 text-base font-semibold"><Icon icon={faNoteSticky} class="text-muted" />{$t("exam.print.extra.title")}</h3>
          <p class="m-0 mt-0.5 text-sm text-muted">{$t("exam.print.extra.hint", { paper: $t(`exam.layout.paper.${print.paperStyle}`) })}</p>
        </div>
        <Button size="sm" variant="outlined" severity="secondary" iconOnly icon={actionIcons.download} disabled={!extraMade} ariaLabel={$t("exam.print.job.download")} title={$t("exam.print.job.download")} onClick={downloadExtraSheet} />
      </div>
      {#if !extraMade}<span class="text-xs text-muted">{$t("exam.print.extra.needsPdf")}</span>{/if}
      <!-- Personalised copies have no sticker sheet: this is where a student who asks for extra paper gets their sticker. -->
      <div class="flex flex-wrap items-center gap-2 border-t border-line pt-3">
        <Button size="sm" variant="outlined" severity="secondary" icon={actionIcons.qr} disabled={!entries?.length} onClick={() => (single = "extra")}>{$t("exam.print.extra.sticker")}</Button>
        <InfoTip text={$t("exam.print.extra.stickerHint")} />
      </div>
    </li>
  </ol>
  {@render pins?.()}
</div>

{#if single && entries}
  {@const copiesJob = single === "copies" || single === "copiesA3"}
  <StickerSheetDialog
    {examId}
    title={$t(single === "extra" ? "exam.print.extra.sticker" : `exam.print.job.${single}`)}
    exam={sharedExam}
    pick="selected"
    stickersOnly={single === "extra"}
    output={copiesJob ? "copies" : "stickers"}
    entries={singleEntries}
    largePrint={single === "copiesA3"}
    loadExamPdf={copiesJob ? loadExamPdf : undefined}
    versionPlan={versionPlan && severalVersions && copiesJob ? { exam: versionPlan.exam, order: copiesOrder, loadPdf: versionPlan.loadPdf } : undefined}
    {copiesUnavailable}
    booklet={single === "copies" ? booklet : null}
    bookletOffsetMm={print.bookletOffsetMm}
    stickersPerStudent={single === "extra" ? 1 : stickers}
    onClose={() => (single = null)}
  />
{/if}
