<script lang="ts">
  /** The Print step's extra-sheet card (issue #228) and its runs for single students: a sticker for extra paper (also with personalised copies, which print no sticker sheet), or stickers and copies for chosen students from a job card through `open`. The dialog downloads itself, so the full-set files and ticks stay valid. */
  import { faNoteSticky } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import StickerSheetDialog from "#lib/components/sharing/StickerSheetDialog.svelte";
  import { Button, Icon, actionIcons } from "#lib/components/ui";
  import type { ComponentProps } from "svelte";
  import type { ExamFileFields } from "#lib/export/fileName";
  import type { PaperStyle } from "#lib/exam/printLayout";
  import type { StickerEntry } from "#lib/qr/stickerSheet";

  type DialogProps = ComponentProps<typeof StickerSheetDialog>;
  type SingleRun = "extra" | "qr" | "copies" | "copiesA3";

  interface Props {
    examId: string;
    /** The file names' exam fields (no version label: copies of every version). */
    exam: ExamFileFields;
    /** The exam's students; null while loading. */
    entries: StickerEntry[] | null;
    paperStyle: PaperStyle;
    /** The stock extra sheet is made for the current paper. */
    extraMade: boolean;
    onDownloadExtra: () => void;
    busy: boolean;
    copiesUnavailable: string | null;
    loadExamPdf: () => Promise<Uint8Array>;
    /** With several versions: as the copies jobs get it. */
    versionPlan: DialogProps["versionPlan"];
    booklet: DialogProps["booklet"];
    bookletOffsetMm: number;
    /** Stickers per student of the sticker job. */
    stickers: number;
  }

  let { examId, exam, entries, paperStyle, extraMade, onDownloadExtra, busy, copiesUnavailable, loadExamPdf, versionPlan, booklet, bookletOffsetMm, stickers }: Props = $props();

  let run = $state<{ kind: SingleRun; entries: StickerEntry[] } | null>(null);
  let copiesJob = $derived(run?.kind === "copies" || run?.kind === "copiesA3");

  /** Opens the dialog for *kind* with that job's students (the copies jobs keep large-print students apart). */
  export function open(kind: SingleRun, list: StickerEntry[]): void {
    run = { kind, entries: list };
  }
</script>

<li class="flex min-w-0 flex-col gap-2 rounded-xl border border-line bg-surface-raised p-4">
  <div class="flex items-start justify-between gap-3">
    <div class="min-w-0 flex-1">
      <h3 class="m-0 flex items-center gap-1.5 text-base font-semibold"><Icon icon={faNoteSticky} class="text-muted" />{$t("exam.print.extra.title")}</h3>
      <p class="m-0 mt-0.5 text-sm text-muted">{$t("exam.print.extra.hint", { paper: $t(`exam.layout.paper.${paperStyle}`) })}</p>
    </div>
    <Button size="sm" variant="outlined" severity="secondary" iconOnly icon={actionIcons.download} disabled={!extraMade} ariaLabel={$t("exam.print.job.download")} title={$t("exam.print.job.download")} onClick={onDownloadExtra} />
  </div>
  {#if !extraMade}<span class="text-xs text-muted">{$t("exam.print.extra.needsPdf")}</span>{/if}
  <div class="flex flex-wrap items-center gap-2 border-t border-line pt-3">
    <Button size="sm" variant="outlined" severity="secondary" icon={actionIcons.qr} disabled={busy || !entries?.length} onClick={() => entries && open("extra", entries)}>{$t("exam.print.extra.sticker")}</Button>
    <InfoTip text={$t("exam.print.extra.stickerHint")} />
  </div>

  {#if run}
    <StickerSheetDialog
      {examId}
      title={$t(run.kind === "extra" ? "exam.print.extra.sticker" : `exam.print.job.${run.kind}`)}
      {exam}
      pick="selected"
      stickersOnly={run.kind === "extra"}
      output={copiesJob ? "copies" : "stickers"}
      entries={run.entries}
      largePrint={run.kind === "copiesA3"}
      loadExamPdf={copiesJob ? loadExamPdf : undefined}
      versionPlan={copiesJob ? versionPlan : undefined}
      {copiesUnavailable}
      booklet={run.kind === "copies" ? booklet : null}
      {bookletOffsetMm}
      stickersPerStudent={run.kind === "extra" ? 1 : stickers}
      onClose={() => (run = null)}
    />
  {/if}
</li>
