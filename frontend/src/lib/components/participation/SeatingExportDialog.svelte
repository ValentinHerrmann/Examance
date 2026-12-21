<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** Seating plan export (docs/dev/participation.md "Export"): PNG at 4K for projectors, SVG, or PDF on A4 with the orientation the plan's shape suggests (the teacher may switch it). Every format carries the title; PNG and SVG hug the drawing, the PDF centres it inside the page margin. Opened through `open`. */
  import { faFileImage, faFilePdf, faImage } from "@fortawesome/free-solid-svg-icons";
  import { get } from "svelte/store";
  import { t } from "#lib/i18n";
  import { Button, Modal, OptionTile } from "#lib/components/ui";
  import { PNG_4K, svgToPdf, svgToPng } from "#lib/components/stats/chartExport";
  import { today } from "#lib/courses/courseRoster";
  import type { SeatingPlan } from "#lib/db/schema";
  import { slug } from "#lib/export/zip";
  import { logExportAction } from "#lib/gdpr/exportAudit";
  import { effectiveSeats } from "#lib/participation/seating";
  import { recommendedOrientation, seatingSvg, type Measure } from "#lib/participation/seatingSvg";
  import { boldMeasure, embedUnicodeFonts } from "#lib/pdf/unicodeFont";
  import { sessionStore } from "#lib/stores/session";
  import { downloadBlob } from "#lib/utils/download";

  type Format = "png" | "svg" | "pdf";
  type Orientation = "portrait" | "landscape";

  interface Props {
    /** The course the export is audit-logged under. */
    courseId: string;
    courseTitle: string;
    /** Student names by id. */
    names: ReadonlyMap<string, string>;
  }

  let { courseId, courseTitle, names }: Props = $props();

  const A4 = { short: 595.28, long: 841.89, margin: 36 };

  let plan = $state.raw<SeatingPlan | null>(null);
  let roomName = $state("");
  let seatNames = $state.raw<Record<string, string> | undefined>(undefined);
  let format = $state<Format>("png");
  let orientation = $state<Orientation>("portrait");
  let busy = $state(false);
  let error = $state("");
  /** Text widths of the font the PDF embeds (Liberation Sans, metric-compatible with the Arial or Helvetica an SVG viewer uses), so names fit their seat in every format. */
  let measure = $state.raw<Measure | null>(null);

  let title = $derived(plan ? `${courseTitle} · ${plan.name}` : "");
  let markup = $derived(plan && measure ? seatingSvg(plan, effectiveSeats(plan, today()), names, { title, subtitle: roomName || undefined, front: $t("participation.seating.front"), measure, seatNames }) : "");
  let recommended = $derived(markup ? recommendedOrientation(markup) : "portrait");

  /** Opens on *plan* as shown (its room's tables, today's seats, the course's *names* for seats); the font loads first, then the suggested orientation is set. */
  export function open(next: SeatingPlan, room?: string, names?: Record<string, string>): void {
    plan = next;
    roomName = room ?? "";
    seatNames = names;
    error = "";
    format = "png";
    if (measure) orientation = recommended;
    else
      boldMeasure().then(
        (m) => {
          measure = m;
          orientation = recommended;
        },
        (err: unknown) => (error = errorText(err)),
      );
  }

  async function download() {
    if (!plan) return;
    busy = true;
    error = "";
    try {
      const paper = orientation === "portrait" ? { width: A4.short, height: A4.long, margin: A4.margin } : { width: A4.long, height: A4.short, margin: A4.margin };
      let blob: Blob;
      if (format === "svg") blob = new Blob([markup], { type: "image/svg+xml;charset=utf-8" });
      else if (format === "pdf") blob = await svgToPdf(markup, title, { paper, fonts: embedUnicodeFonts });
      else blob = await svgToPng(markup, PNG_4K);
      // Student names leave the app, so the export is audit-logged like the participation CSV.
      await logExportAction(courseId, format.toUpperCase(), get(sessionStore).sessionKey, "Seating plan export");
      downloadBlob(blob, `${slug(courseTitle + "-" + plan.name, "seating-plan")}.${format}`);
      plan = null;
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }

  function orientationTitle(o: Orientation): string {
    const name = $t(o === "portrait" ? "participation.export.portrait" : "participation.export.landscape");
    return o === recommended ? `${name} (${$t("participation.export.recommended")})` : name;
  }
</script>

{#if plan}
  <Modal open size="medium" title={$t("participation.export.title")} {error} onClose={() => (plan = null)}>
    <div class="flex flex-col gap-3">
      <p class="m-0 text-sm text-muted">{$t("participation.export.hint")}</p>
      <div class="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label={$t("participation.export.format")}>
        <OptionTile compact name="seating-export-format" value="png" checked={format === "png"} icon={faImage} title="PNG" text={$t("participation.export.png")} onToggle={() => (format = "png")} />
        <OptionTile compact name="seating-export-format" value="svg" checked={format === "svg"} icon={faFileImage} title="SVG" text={$t("participation.export.svg")} onToggle={() => (format = "svg")} />
        <OptionTile compact name="seating-export-format" value="pdf" checked={format === "pdf"} icon={faFilePdf} title="PDF" text={$t("participation.export.pdf")} onToggle={() => (format = "pdf")} />
      </div>
      {#if format === "pdf"}
        <div class="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label={$t("participation.export.orientation")}>
          {#each ["portrait", "landscape"] as const as o (o)}
            <OptionTile compact dense name="seating-export-orientation" value={o} checked={orientation === o} title={orientationTitle(o)} onToggle={() => (orientation = o)} />
          {/each}
        </div>
      {/if}
    </div>
    {#snippet footer()}
      <Button variant="outlined" severity="secondary" onClick={() => (plan = null)}>{$t("common.cancel")}</Button>
      <Button loading={busy || !markup} disabled={busy || !markup} onClick={() => void download()}>{$t("participation.export.download")}</Button>
    {/snippet}
  </Modal>
{/if}
