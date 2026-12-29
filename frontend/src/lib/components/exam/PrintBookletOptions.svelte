<script lang="ts">
  import { faPrint, faWandMagicSparkles } from "@fortawesome/free-solid-svg-icons";
  import SectionHeading from "#lib/components/help/SectionHeading.svelte";
  import { t } from "#lib/i18n";
  import { Button, Field, OptionTile, actionIcons, controlClass, controlCompactClass } from "#lib/components/ui";
  import { clampBookletOffset, MAX_BOOKLET_OFFSET } from "#lib/exam/printLayout";
  import { downloadBookletTestSheet } from "#lib/qr/booklet";

  /** The Print step's booklet choices: who arranges the pages, and the shift for printers that print off-centre. */
  interface Props {
    booklet: "impose" | "printer";
    offsetMm: number;
    onBooklet: (booklet: "impose" | "printer") => void;
    onOffset: (mm: number) => void;
  }

  let { booklet, offsetMm, onBooklet, onOffset }: Props = $props();

  let testing = $state(false);
  async function downloadTestSheet() {
    testing = true;
    try {
      await downloadBookletTestSheet();
    } finally {
      testing = false;
    }
  }
</script>

<div class="flex flex-col gap-2" role="radiogroup" aria-labelledby="print-booklet-label">
  <SectionHeading id="print-booklet-label" label={$t("exam.print.booklet.legend")} info={$t("exam.print.booklet.info")} />
  <div class="@container">
    <div class="grid grid-cols-1 gap-2 @xs:grid-cols-2">
      <OptionTile compact name="print-booklet" value="impose" checked={booklet === "impose"} icon={faWandMagicSparkles} title={$t("exam.print.booklet.impose")} text={$t("exam.print.booklet.imposeText")} onchange={() => onBooklet("impose")} />
      <OptionTile compact name="print-booklet" value="printer" checked={booklet === "printer"} icon={faPrint} title={$t("exam.print.booklet.printer")} text={$t("exam.print.booklet.printerText")} onchange={() => onBooklet("printer")} />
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
        value={offsetMm}
        onchange={(e) => {
          const next = clampBookletOffset(e.currentTarget.value);
          e.currentTarget.value = String(next);
          if (next !== offsetMm) onOffset(next);
        }}
        class="{controlClass} {controlCompactClass}"
      />
    </Field>
    <Button size="sm" variant="outlined" severity="secondary" icon={actionIcons.download} loading={testing} disabled={testing} onClick={downloadTestSheet}>{$t("exam.print.booklet.testSheet")}</Button>
  </div>
{/if}
