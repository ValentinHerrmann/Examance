<script lang="ts">
  import { faUser } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { Badge, Button, Checkbox, actionIcons } from "#lib/components/ui";
  import StickerSheetForm from "#lib/components/sharing/StickerSheetForm.svelte";
  import type { PrintJobId } from "#lib/exam/examChecks";
  import type { StickerEntry } from "#lib/qr/stickerSheet";
  import type { ExamFileFields } from "#lib/export/fileName";
  import type { ExamRecord, ExamVersion } from "#lib/db/schema";

  /** One print job of the Print step (issue #212): its title and hint, make and download actions, options and the "printed" tick; `PrintPlan` owns the state and passes what this row shows. */
  interface Props {
    job: PrintJobId;
    /** 1-based position in the job list. */
    index: number;
    /** The job's PDF was made for the current content and print settings; one of an earlier visit is made again on download. */
    available: boolean;
    /** Files are being made: no second run. */
    making: boolean;
    /** The "printed" tick is current / its content changed since / it may be ticked now. */
    valid: boolean;
    changed: boolean;
    canTick: boolean;
    /** Whether the content stamps are known (the tick cannot be saved without them). */
    hasStamps: boolean;
    /** When the tick was set (ISO), for the badge. */
    printedAt: string;
    busy: boolean;
    studentCount: number;
    /** Several versions: the sheets are downloaded per version. */
    multi: boolean;
    sheetVersions: ExamVersion[];
    versionCounts: ReadonlyMap<string, number>;
    versionCurrent: (versionId: string, variant: "angabe" | "loesung") => boolean;
    /** The QR jobs' form: students of this job (null while loading), why copies are unavailable, and what the form is built from. */
    entries: StickerEntry[] | null;
    list: StickerEntry[] | undefined;
    copiesUnavailable: string | null;
    examId: string;
    sharedExam: ExamFileFields;
    loadExamPdf: () => Promise<Uint8Array>;
    versionPlan: { exam: Pick<ExamRecord, "id" | "versions">; order: "roster" | "perVersion"; loadPdf: (versionId: string) => Promise<Uint8Array> } | undefined;
    booklet: "impose" | "printer" | null;
    bookletOffsetMm: number;
    stickers: number;
    /** Out: makes this job's PDF. */
    create?: () => Promise<void>;
    onDownloadSheet: (job: "exam" | "solution") => void;
    onDownload: () => void;
    onDownloadVersion: (version: ExamVersion, job: "exam" | "solution") => void;
    onSingle: (list: StickerEntry[]) => void;
    onPdf: (pdf: Uint8Array, fileName: string, download?: { bytes: Uint8Array; fileName: string; type: string }) => void;
    /** The sticker form's settings, as a key for the made file. */
    onChoice: (choice: string) => void;
    onTick: (on: boolean) => void;
  }

  let { job, index, available, making, valid, changed, canTick, hasStamps, printedAt, busy, studentCount, multi, sheetVersions, versionCounts, versionCurrent, entries, list, copiesUnavailable, examId, sharedExam, loadExamPdf, versionPlan, booklet, bookletOffsetMm, stickers, create = $bindable(), onDownloadSheet, onDownload, onDownloadVersion, onSingle, onPdf, onChoice, onTick }: Props = $props();

  let sheet = $derived(job === "exam" || job === "solution");
</script>

  <li class="flex min-w-0 flex-col gap-3 rounded-xl border bg-surface-raised p-4 {valid ? 'border-success' : 'border-line'}">
    <div class="flex flex-wrap items-start justify-between gap-3">
      <div class="min-w-48 flex-1">
        <h3 class="m-0 text-base font-semibold"><span class="me-1.5 text-muted tabular-nums">{index}.</span>{$t(`exam.print.job.${job}`)}</h3>
        <p class="m-0 mt-0.5 text-sm text-muted">
          {#if job === "exam"}{studentCount > 0 ? $t("exam.print.job.examHint", { count: studentCount }) : $t("exam.print.job.examHintNoCount")}{:else}{$t(`exam.print.job.${job}Hint`)}{/if}
        </p>
      </div>
      <div class="flex flex-wrap items-center gap-1">
        {#if sheet && multi}
          <!-- Per version below. -->
        {:else if sheet}
          <Button size="sm" variant="outlined" severity="secondary" icon={actionIcons.download} disabled={making || !available} onClick={() => onDownloadSheet(job === "exam" ? "exam" : "solution")}>{$t("exam.print.job.download")}</Button>
        {:else}
          
          {#if list?.length && !((job === "copies" || job === "copiesA3") && copiesUnavailable)}
            <Button size="sm" variant="outlined" severity="secondary" icon={faUser} disabled={busy} onClick={() => onSingle(list)}>{$t("exam.print.job.single")}</Button>
          {/if}
          <Button size="sm" variant="outlined" severity="secondary" icon={actionIcons.download} disabled={making || !available} onClick={onDownload}>{$t("exam.print.job.download")}</Button>
        {/if}
      </div>
    </div>

    {#if sheet && multi}
      <ul class="m-0 flex list-none flex-wrap gap-2 p-0" aria-label={$t("versions.print.table.perVersion")}>
        {#each sheetVersions as v (v.id)}
          {@const variant = job === "exam" ? "angabe" : "loesung"}
          <li>
            <Button size="sm" variant="outlined" severity="secondary" icon={actionIcons.download} disabled={making || !(available || versionCurrent(v.id, variant))} title={available || versionCurrent(v.id, variant) ? undefined : $t("versions.print.table.compileFirst", { label: v.label })} onClick={() => onDownloadVersion(v, job === "exam" ? "exam" : "solution")}>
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
          entries={list}
          output={job === "qr" ? "stickers" : "copies"}
          largePrint={job === "copiesA3"}
          loadExamPdf={job === "qr" ? undefined : loadExamPdf}
          versionPlan={job === "qr" ? undefined : versionPlan}
          booklet={job === "copies" ? booklet : null}
          {bookletOffsetMm}
          stickersPerStudent={stickers}
          bind:create
          onChoice={job === "qr" ? onChoice : undefined}
          onPdf={(pdf, _kind, fileName, download) => onPdf(pdf, fileName, download)}
        />
      {/if}
    {/if}

    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-3">
      <Checkbox checked={valid} disabled={busy || !hasStamps || !canTick} onRequest={onTick} label={$t("exam.print.job.printed")} />
      {#if valid}
        <Badge size="xs" severity="success">{$t("exam.print.job.printedAt", { date: $fmt.dateTime(printedAt) })}</Badge>
      {:else if changed}
        <span class="text-xs text-warning-fg">{$t("exam.print.job.changed")}</span>
      {:else if !canTick}
        <span class="text-xs text-muted">{$t("exam.print.job.needsPdf")}</span>
      {/if}
    </div>
  </li>
