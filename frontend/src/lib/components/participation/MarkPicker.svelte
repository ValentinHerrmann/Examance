<script lang="ts">
  /** A participation mark (issue #389): the scheme's symbols, then (with `grades`) a direct grade on the course scale, both through `gradebook/GradeValuePicker`; picking in one clears the other. */
  import { t } from "#lib/i18n";
  import GradeValuePicker from "#lib/components/gradebook/GradeValuePicker.svelte";
  import type { GradingScheme } from "#lib/db/schema";
  import type { Mark } from "#lib/gradebook/scales";
  import type { NoteMark } from "#lib/participation/notes";

  interface Props {
    scheme: GradingScheme;
    mark: NoteMark;
    size?: "sm" | "lg";
    disabled?: boolean;
    /** Offer direct grades too (`scheme.participation.grades`). */
    grades?: boolean;
    /** An empty mark clears it; *tendencyMayFollow* as in `GradeValuePicker`. */
    onPick: (mark: NoteMark, tendencyMayFollow?: boolean) => void;
  }

  let { scheme, mark, size = "sm", disabled = false, grades = false, onPick }: Props = $props();

  const pick = (m: Mark, more?: boolean) => onPick({ symbol: m.symbol, value: m.value, tendency: m.tendency }, more);
</script>

<div class="flex min-w-0 flex-col gap-2">
  {#if scheme.symbols.length}
    <GradeValuePicker scale="symbols" {scheme} {size} {disabled} symbol={mark.symbol} label={$t("participation.mark.symbols")} onPick={pick} />
  {/if}
  {#if grades}<GradeValuePicker scale={scheme.scale} {scheme} {size} {disabled} value={mark.symbol ? undefined : mark.value} tendency={mark.symbol ? undefined : mark.tendency} label={$t("participation.mark.grade")} onPick={pick} />{/if}
</div>
