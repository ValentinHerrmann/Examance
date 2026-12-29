<script lang="ts">
  /** Prints QR name stickers, optionally with personal key slips (issues #83, #207), or the QR codes directly onto personalised exam copies (issue #211). It prints the exam's students as entered on the Students page, chosen ones with `pick` (extra paper, a lost sticker, a spoiled copy), or only their key slips (reprint of lost keys). Shown inline on the Print page and inside `StickerSheetDialog` (issue #212). */
  import { failureText } from "#lib/utils/errorText";
  import { onMount, untrack } from "svelte";
  import { get } from "svelte/store";
  import { t } from "#lib/i18n";
  import { faKey, faQrcode, faScissors, faTag, faUser, faUserCheck, faUsers } from "@fortawesome/free-solid-svg-icons";
  import { Alert, Button, Checkbox, OptionTile, TextInput, actionIcons } from "#lib/components/ui";
  import { Selection } from "#lib/utils/selection.svelte";
  import { downloadBlob } from "#lib/utils/download";
  import { ZipBuilder } from "#lib/export/zip";
  import { examFileName, FILE_KIND, type ExamFileFields } from "#lib/export/fileName";
  import { renderExamCopies, type ExamCopies } from "#lib/qr/examCopies";
  import type { ExamRecord } from "#lib/db/schema";
  import type { CopiesOrder } from "#lib/exam/examChecks";
  import { copyRuns, copyVersionOf, singleSheetLoader, unplannedStudents, versionsInUse } from "#lib/exam/versionPrint";
  import { hasSeveralVersions } from "#lib/exam/versions";
  import { imposeBooklet, scaleToA3, splitCopies } from "#lib/qr/booklet";
  import { printedLabel, renderStickerSheet, STICKER_GRID, type StickerEntry } from "#lib/qr/stickerSheet";
  import { chosenEntries, loadStickerEntries, pickerRows, stickerIdIssues } from "#lib/sharing/stickerEntries";
  import { examRepository } from "#lib/repositories/examRepository";
  import { examBaseMinutes } from "#lib/students/timeExtension";
  import { awaitSessionReady, sessionStore } from "#lib/stores/session";
  import { studentsHref } from "#lib/utils/links";
  import InfoTip from "#lib/components/help/InfoTip.svelte";

  interface Props {
    /** Prints the exam's students (entered on the Students page). */
    examId: string;
    /** The exam's fields for the file names and the copies' PDF title (else read with the students). */
    exam?: ExamFileFields;
    /** Starts with only the key slips (reprint from the Share page). */
    keysOnly?: boolean;
    /** Offers printing for chosen students only (a sticker for extra paper, a lost sticker, a spoiled copy); `"selected"` starts with the choice open. */
    pick?: "all" | "selected";
    /** Prints the QR codes alone: no key slip choice (a sticker for extra paper; the student has their key already). */
    stickersOnly?: boolean;
    /** The compiled student sheet; offers printing onto exam copies. */
    loadExamPdf?: () => Promise<Uint8Array>;
    /** An exam with several versions (issues #339, #348): each student's copy is made from their planned version's sheet, in this order; `loadPdf` gives the current sheet of one version. */
    versionPlan?: { exam: Pick<ExamRecord, "id" | "versions">; order: CopiesOrder; loadPdf: (versionId: string) => Promise<Uint8Array> };
    /** Why exam copies cannot be printed (shown next to the greyed-out option), or null. */
    copiesUnavailable?: string | null;
    /** True while a PDF is being made; a dialog keeps itself open meanwhile. */
    busy?: boolean;
    /** Fixes the output (the Print step's job rows): no choice shown, and the student count line is left to the page. */
    output?: "stickers" | "copies";
    /** The students, when the page already read them (else the form reads them). */
    entries?: StickerEntry[];
    /** These are the large-print students: their copies are enlarged to A3 and never bound as booklets (issue #265). The caller passes only them as `entries`. */
    largePrint?: boolean;
    /** Booklet exams (issue #220): copies imposed onto A3 by Examance, or one file per student for the printer's booklet function; null prints A4 copies as they are. */
    booklet?: "impose" | "printer" | null;
    /** Shift of imposed A3 sheets in mm (issue #228). */
    bookletOffsetMm?: number;
    /** Stickers each student needs (one per sheet with a sticker box on every sheet); the starting value of the count field. */
    stickersPerStudent?: number;
    /** A PDF was handed to the browser: which kind. */
    onDone?: (kind: "stickers" | "copies" | "keys") => void;
    /** Instead of downloading, hand the made PDF to the page (the Print step previews it and offers the download itself); the form then shows no button of its own and the page calls `create`. `download` replaces the PDF as the file to save (the per-student ZIP). */
    onPdf?: (pdf: Uint8Array, kind: "stickers" | "copies" | "keys", fileName: string, download?: SavedFile) => void;
    /** Tells the page the sheet's settings as one key, so it knows when a made PDF no longer fits them. */
    onChoice?: (choice: string) => void;
    /** Out: makes the PDF (with `onPdf`). */
    create?: () => Promise<void>;
  }

  let {
    examId,
    exam: givenExam,
    keysOnly: startKeysOnly = false,
    pick,
    stickersOnly = false,
    loadExamPdf,
    versionPlan,
    copiesUnavailable = null,
    busy = $bindable(false),
    output: fixedOutput,
    entries,
    largePrint = false,
    booklet = null,
    bookletOffsetMm = 0,
    stickersPerStudent = 1,
    onDone,
    onPdf,
    onChoice,
    create = $bindable(),
  }: Props = $props();

  interface SavedFile {
    bytes: Uint8Array;
    fileName: string;
    type: string;
  }

  // The starting choice only; the form owns it from then on.
  const initialKeysOnly = untrack(() => startKeysOnly);
  let examEntries = $state.raw<StickerEntry[]>([]);
  let loadError = $state("");
  let loading = $state(true);
  let copies = $state(String(untrack(() => stickersPerStudent)));
  let skip = $state("0");
  // One choice instead of two checkboxes that exclude each other (issue #212).
  type What = "stickers" | "stickersKeys" | "keys";
  let what = $state<What>(initialKeysOnly ? "keys" : untrack(() => (stickersOnly ? "stickers" : "stickersKeys")));
  let keys = $derived(what !== "stickers");
  let keysOnly = $derived(what === "keys");
  let chosenOutput = $state<"stickers" | "copies">("stickers");
  let output = $derived(fixedOutput ?? chosenOutput);
  // Chosen students by their index in the list (payloads may repeat for students without a sticker ID).
  let scope = $state<"all" | "selected">(untrack(() => pick ?? "all"));
  const chosen = new Selection();
  let filter = $state("");
  let allEntries = $derived(entries ?? examEntries);
  let partial = $derived(!!pick && scope === "selected");
  let list = $derived(partial ? chosenEntries(allEntries, chosen) : allEntries);
  let shownEntries = $derived(pickerRows(allEntries, filter));
  // A partial run is named after its student (or its count), so it never passes for the full set.
  let partLabel = $derived.by(() => {
    if (!partial) return undefined;
    return list.length === 1 ? list[0].label : String(list.length);
  });
  let progress = $state("");
  let copiesMode = $derived(output === "copies" && !copiesUnavailable);
  // Key slips alone print on plain paper: no labels, so no copies or used cells.
  let onlyKeys = $derived(!copiesMode && keysOnly);
  // Personalised page codes name the student by sticker ID (issue #220): a shared ID blocks copies, a missing one leaves only the cover code.
  let idIssues = $derived(copiesMode ? stickerIdIssues(list, allEntries) : null);
  // With several versions every student needs a planned version (the Students step sets it).
  let severalVersions = $derived(!!versionPlan && hasSeveralVersions(versionPlan.exam));
  let unplanned = $derived(copiesMode && severalVersions && versionPlan ? unplannedStudents(list, versionPlan.exam) : []);
  let error = $state("");
  let loadedExam = $state.raw<ExamFileFields | undefined>(undefined);
  let fileExam = $derived<ExamFileFields>(givenExam ?? loadedExam ?? {});

  onMount(async () => {
    if (entries) {
      loading = false;
      return;
    }
    try {
      await awaitSessionReady();
      // The working time turns an extension in percent into its printed minutes (issue #265); without the exam it prints the percent alone.
      const key = get(sessionStore).sessionKey;
      const exam = await examRepository.getById(examId, key).catch(() => undefined);
      loadedExam = exam;
      examEntries = await loadStickerEntries(examId, key, examBaseMinutes(exam));
    } catch (err) {
      // A failed read is reported, never shown as "no students yet" (issue #212).
      loadError = failureText($t("sharing.stickers.loadFailed"), err);
    } finally {
      loading = false;
    }
  });

  const clamp = (value: string, min: number, max: number) => Math.min(max, Math.max(min, Math.floor(Number(value) || 0)));

  function deliver(pdf: Uint8Array, kind: "stickers" | "copies" | "keys", fileName: string, download?: SavedFile) {
    if (onPdf) onPdf(pdf, kind, fileName, download);
    else if (download) downloadBlob(new Blob([download.bytes as BlobPart], { type: download.type }), download.fileName);
    else downloadBlob(new Blob([pdf as BlobPart], { type: "application/pdf" }), fileName);
    onDone?.(kind);
  }

  /** One run of copies as the chosen print way needs them: A4 one after the other, A3 booklets, or (for the printer's booklet function) a ZIP with one A4 file per student. With `largePrint` every sheet is enlarged to A3, always as loose sheets (issue #265). *suffix* (a version label) joins the file names. */
  async function arrangeCopies(list: StickerEntry[], { pdf, pagesPerEntry }: ExamCopies, suffix?: string) {
    const name = (kind: string, ext = "pdf") => examFileName(fileExam, [kind, suffix, partLabel], ext);
    if (largePrint) return { pdf: await scaleToA3(pdf), fileName: name(FILE_KIND.copiesA3) };
    if (booklet === "impose") return { pdf: await imposeBooklet(pdf, pagesPerEntry, bookletOffsetMm), fileName: name(FILE_KIND.booklets) };
    if (booklet === "printer") {
      const zip = new ZipBuilder();
      const files = await splitCopies(pdf, pagesPerEntry, list.map((e, i) => examFileName(fileExam, [e.number ?? String(i + 1).padStart(3, "0"), e.label, suffix])));
      for (const file of files) zip.add(`${file.name}.pdf`, file.pdf);
      return { pdf, fileName: name(FILE_KIND.copies), download: { bytes: zip.toBytes(), fileName: name(FILE_KIND.copies, "zip"), type: "application/zip" } };
    }
    return { pdf, fileName: name(FILE_KIND.copies) };
  }

  /** The preview of several runs in one PDF. */
  async function mergePdfs(pdfs: Uint8Array[]): Promise<Uint8Array> {
    const lib = await import("pdf-lib");
    const out = await lib.PDFDocument.create();
    for (const bytes of pdfs) {
      const src = await lib.PDFDocument.load(bytes); // NOSONAR: one PDF at a time
      for (const page of await out.copyPages(src, src.getPageIndices())) out.addPage(page); // NOSONAR: as above
    }
    return out.save();
  }

  async function deliverCopies(list: StickerEntry[], examPdf: Uint8Array | undefined) {
    const issues = stickerIdIssues(list, allEntries);
    if (issues.duplicates.length) throw new Error($t("sharing.stickers.idDuplicates", { names: issues.duplicates.join(", ") }));
    const base = { examTitle: fileExam.title ?? "", examId };
    if (!versionPlan || !severalVersions) {
      if (!examPdf) throw new Error($t("sharing.stickers.noExamPdf"));
      const made = await arrangeCopies(list, await renderExamCopies(examPdf, list, base));
      deliver(made.pdf, "copies", made.fileName, made.download);
      return;
    }
    const exam = versionPlan.exam;
    const missing = unplannedStudents(list, exam);
    if (missing.length) throw new Error($t("versions.print.unplanned", { names: missing.join(", ") }));
    // Each version's sheet once, whoever writes it.
    const sheets = new Map<string, Uint8Array>();
    for (const version of versionsInUse(list, exam)) sheets.set(version.id, await versionPlan.loadPdf(version.id)); // NOSONAR: one compile at a time
    const options = { ...base, versionOf: copyVersionOf(exam) };
    const runs = copyRuns(list, exam, versionPlan.order);
    if (runs.length === 1 && !runs[0].version) {
      const made = await arrangeCopies(list, await renderExamCopies(sheets, list, options));
      deliver(made.pdf, "copies", made.fileName, made.download);
      return;
    }
    // One file per version: the preview shows them one after the other, the download is a ZIP of them.
    const zip = new ZipBuilder();
    const parts: Uint8Array[] = [];
    for (const run of runs) {
      const made = await arrangeCopies(run.entries, await renderExamCopies(sheets, run.entries, options), run.version?.label); // NOSONAR: one version at a time
      parts.push(made.pdf);
      zip.add(made.download?.fileName ?? made.fileName, made.download?.bytes ?? made.pdf);
    }
    let kind: string = booklet === "impose" ? FILE_KIND.booklets : FILE_KIND.copies;
    if (largePrint) kind = FILE_KIND.copiesA3;
    deliver(await mergePdfs(parts), "copies", examFileName(fileExam, [kind, partLabel], "pdf"), { bytes: zip.toBytes(), fileName: examFileName(fileExam, [kind, partLabel], "zip"), type: "application/zip" });
  }

  async function download() {
    busy = true;
    error = "";
    try {
      if (!list.length) {
        error = $t(partial ? "sharing.stickers.pickNone" : "sharing.stickers.empty");
        return;
      }
      if (copiesMode && (loadExamPdf || versionPlan)) {
        progress = $t("sharing.stickers.compiling");
        await deliverCopies(list, severalVersions ? undefined : await singleSheetLoader(loadExamPdf, versionPlan)?.());
        return;
      }
      const pdf = await renderStickerSheet(list, {
        copies: clamp(copies, 1, 10),
        skip: clamp(skip, 0, STICKER_GRID.cols * STICKER_GRID.rows - 1),
        keys,
        keysOnly: onlyKeys,
      });
      deliver(pdf, onlyKeys ? "keys" : "stickers", examFileName(fileExam, [onlyKeys ? FILE_KIND.keys : FILE_KIND.qr, partLabel], "pdf"));
    } catch (err) {
      error = failureText($t("sharing.errors.stickers"), err);
    } finally {
      busy = false;
      progress = "";
    }
  }

  $effect.pre(() => {
    untrack(() => (create = download));
  });

  $effect.pre(() => {
    const choice = [what, copies, skip].join("|");
    untrack(() => onChoice?.(choice));
  });

  // The choice holds list positions: a new or reordered list would point them at other students.
  $effect.pre(() => {
    const listed = allEntries;
    untrack(() => {
      if (listed) chosen.clear();
    });
  });

  // The page learns the sheet count after its PDF loads: the count field follows until it is edited.
  let suggested = untrack(() => stickersPerStudent);
  $effect.pre(() => {
    const next = stickersPerStudent;
    untrack(() => {
      if (copies === String(suggested)) copies = String(next);
      suggested = next;
    });
  });
</script>

<div class="flex flex-col gap-3">
  {#if loadExamPdf && !initialKeysOnly && !fixedOutput}
    <fieldset class="flex flex-col gap-2" disabled={busy}>
      <legend class="mb-2 text-sm text-muted">{$t("sharing.stickers.output")}</legend>
      <div class="@container">
        <div class="grid grid-cols-1 gap-2 @xs:grid-cols-2">
          <OptionTile compact name="sticker-output" value="stickers" checked={output === "stickers"} icon={faTag} title={$t("sharing.stickers.outputStickers")} text={$t("sharing.stickers.outputStickersText")} onchange={() => (chosenOutput = "stickers")} />
          <!-- Greyed out with its reason as the tile line, never hidden. -->
          <OptionTile compact name="sticker-output" value="copies" checked={output === "copies"} disabled={!!copiesUnavailable} icon={faUser} title={$t("sharing.stickers.outputCopies")} text={copiesUnavailable ?? $t("sharing.stickers.outputCopiesText")} onchange={() => (chosenOutput = "copies")} />
        </div>
      </div>
    </fieldset>
  {/if}

  {#if !fixedOutput}
  <p class="m-0 text-sm text-muted">{copiesMode ? $t("sharing.stickers.copiesIntro") : $t("sharing.stickers.intro")}</p>

  <!-- Student data is entered only on the Students page; this form prints what is there. -->
  <div class="flex flex-wrap items-center justify-between gap-2 text-sm">
    {#if loadError}
      <Alert severity="danger" class="w-full">{loadError}</Alert>
    {:else if loading}
      <span class="text-muted">{$t("sharing.share.loading")}</span>
    {:else if examEntries.length}
      <span>{$t("sharing.stickers.examCount", { count: examEntries.length })}</span>
    {:else}
      <span class="text-warning-fg">{$t("lms.students.noneYet")}</span>
    {/if}
    <Button size="sm" variant="text" icon={actionIcons.edit} href={studentsHref(examId)}>{$t("lms.students.manage")}</Button>
  </div>
  {:else if loadError}
    <Alert severity="danger">{loadError}</Alert>
  {/if}

  {#if pick && allEntries.length}
    <fieldset class="m-0 flex flex-col gap-1.5 border-0 p-0" disabled={busy}>
      <legend class="mb-1 text-sm font-medium">{$t("sharing.stickers.pick")}</legend>
      <div class="@container">
        <div class="grid grid-cols-1 gap-2 @xs:grid-cols-2">
          <OptionTile compact name="sticker-pick-{examId}" value="all" checked={scope === "all"} icon={faUsers} title={$t("sharing.stickers.pickAll")} text={$t("sharing.stickers.pickAllText", { count: allEntries.length })} onchange={() => (scope = "all")} />
          <OptionTile compact name="sticker-pick-{examId}" value="selected" checked={scope === "selected"} icon={faUserCheck} title={$t("sharing.stickers.pickSelected")} text={$t("sharing.stickers.pickSelectedText", { count: chosen.size })} onchange={() => (scope = "selected")} />
        </div>
      </div>
      {#if scope === "selected"}
        <TextInput size="sm" type="search" bind:value={filter} placeholder={$t("sharing.stickers.pickFilter")} aria-label={$t("sharing.stickers.pickFilter")} />
        <ul class="m-0 flex max-h-60 list-none flex-col gap-1 overflow-y-auto rounded-md border border-line p-2">
          {#each shownEntries as { entry, id } (id)}
            <li><Checkbox checked={chosen.has(id)} onChange={(on) => chosen.toggle(id, on)} label={printedLabel(entry)} /></li>
          {:else}
            <li class="text-sm text-muted">{$t("sharing.stickers.pickNoMatch")}</li>
          {/each}
        </ul>
      {/if}
    </fieldset>
  {/if}

  {#if unplanned.length}
    <Alert severity="danger">{$t("versions.print.unplanned", { names: unplanned.join(", ") })} <a href={studentsHref(examId)}>{$t("versions.print.assignInStudents")}</a></Alert>
  {/if}
  {#if idIssues?.duplicates.length}
    <Alert severity="danger">{$t("sharing.stickers.idDuplicates", { names: idIssues.duplicates.join(", ") })} <a href={studentsHref(examId)}>{$t("lms.students.manage")}</a></Alert>
  {:else if idIssues?.missing.length}
    <Alert severity="warning">{$t("sharing.stickers.idMissing", { names: idIssues.missing.join(", ") })} <a href={studentsHref(examId)}>{$t("lms.students.manage")}</a></Alert>
  {/if}

  {#if copiesMode}
    <p class="m-0 text-sm text-muted">{$t(booklet ? "sharing.stickers.copiesBookletHint" : "sharing.stickers.copiesPrintHint")}</p>
  {:else if !stickersOnly}
    <fieldset class="m-0 flex flex-col gap-1.5 border-0 p-0" disabled={busy}>
      <legend class="mb-1 text-sm font-medium">{$t("sharing.stickers.what")}</legend>
      <div class="@container">
        <div class="grid grid-cols-1 gap-2 @xs:grid-cols-3">
          <OptionTile compact name="sticker-what-{examId}" value="stickersKeys" checked={what === "stickersKeys"} icon={faKey} title={$t("sharing.stickers.whatStickersKeys")} text={$t("sharing.stickers.whatStickersKeysText")} onchange={() => (what = "stickersKeys")}>
            {#snippet titleExtra()}<InfoTip text={$t("sharing.stickers.keysHint")} />{/snippet}
          </OptionTile>
          <OptionTile compact name="sticker-what-{examId}" value="stickers" checked={what === "stickers"} icon={faQrcode} title={$t("sharing.stickers.whatStickers")} text={$t("sharing.stickers.whatStickersText")} onchange={() => (what = "stickers")} />
          <OptionTile compact name="sticker-what-{examId}" value="keys" checked={what === "keys"} icon={faScissors} title={$t("sharing.stickers.whatKeys")} text={$t("sharing.stickers.whatKeysText")} onchange={() => (what = "keys")}>
            {#snippet titleExtra()}<InfoTip text={$t("sharing.stickers.keysOnlyHint")} />{/snippet}
          </OptionTile>
        </div>
      </div>
    </fieldset>
  {/if}
  {#if !copiesMode && !onlyKeys}
    <!-- Two small number fields on one line. -->
    <div class="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
      <label class="flex items-center gap-2 whitespace-nowrap">
        <span class="w-16 shrink-0"><TextInput size="sm" type="number" min="1" max="10" bind:value={copies} disabled={busy} /></span>
        {$t("sharing.stickers.copies")}
      </label>
      <label class="flex items-center gap-2 whitespace-nowrap">
        <span class="w-16 shrink-0"><TextInput size="sm" type="number" min="0" max={STICKER_GRID.cols * STICKER_GRID.rows - 1} bind:value={skip} disabled={busy} /></span>
        {$t("sharing.stickers.skip")}
      </label>
      <InfoTip text={$t("sharing.stickers.skipHint")} />
    </div>
  {/if}

  {#if error}<Alert severity="danger">{error}</Alert>{/if}

  {#if onPdf}
    {#if progress}<span class="text-sm text-muted" role="status">{progress}</span>{/if}
  {:else}
  <div class="flex flex-wrap items-center justify-end gap-2">
    {#if progress}<span class="text-sm text-muted" role="status">{progress}</span>{/if}
    <Button icon={actionIcons.qr} loading={busy} disabled={busy || !!loadError || loading || ((fixedOutput !== undefined || partial) && !list.length)} title={partial && !list.length ? $t("sharing.stickers.pickNone") : undefined} onClick={download}>{$t("sharing.stickers.download")}</Button>
  </div>
  {/if}
</div>
