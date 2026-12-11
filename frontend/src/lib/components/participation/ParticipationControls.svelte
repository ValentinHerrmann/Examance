<script lang="ts">
  /** The participation page's controls, above the class list and in the fullscreen seating plan's header: period, list/seating switch, seating plans, export and symbols. */
  import { faChair, faDownload, faList, faSliders, faTableCells } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, Field, Select } from "#lib/components/ui";
  import type { GradeItemRecord } from "#lib/db/schema";

  interface Props {
    periods: readonly GradeItemRecord[];
    period: GradeItemRecord | undefined;
    view: "list" | "seating";
    readonly: boolean;
    onPeriod: (itemId: string) => void;
    onList: () => void;
    onSeating: () => void;
    onSeatingPlans: () => void;
    onSymbols: () => void;
    /** Exports the shown seating plan; absent while there is nothing to export. */
    onExport?: () => void;
    /** Seating plans are an app module of their own (issue #219); without it only the list shows. */
    seating?: boolean;
  }

  let { periods, period, view, readonly, onPeriod, onList, onSeating, onSeatingPlans, onSymbols, onExport, seating = true }: Props = $props();
</script>

{#if period}
  <Field compact label={$t("participation.period.label")} class="w-full min-w-0 sm:w-56">
    {#snippet children({ id })}
      <Select {id} size="sm" value={period?.id ?? ""} onchange={(e) => onPeriod(e.currentTarget.value)}>
        {#each periods as p (p.id)}<option value={p.id}>{p.title}</option>{/each}
      </Select>
    {/snippet}
  </Field>
{/if}
{#if seating}
<div class="flex gap-1" role="group" aria-label={$t("participation.view.label")}>
  <Button iconOnly variant="outlined" severity="secondary" icon={faList} pressed={view === "list"} ariaLabel={$t("participation.view.list")} title={$t("participation.view.list")} onClick={onList} />
  <Button iconOnly variant="outlined" severity="secondary" icon={faTableCells} pressed={view === "seating"} ariaLabel={$t("participation.view.seating")} title={$t("participation.view.seating")} onClick={onSeating} />
</div>
{/if}
{#if !readonly || (seating && onExport)}
  <div class="flex gap-1">
    {#if !readonly && seating}<Button iconOnly variant="outlined" severity="secondary" icon={faChair} ariaLabel={$t("participation.seatingPlans")} title={$t("participation.seatingPlans")} onClick={onSeatingPlans} />{/if}
    {#if seating && onExport}<Button iconOnly variant="outlined" severity="secondary" icon={faDownload} ariaLabel={$t("participation.export.title")} title={$t("participation.export.title")} onClick={onExport} />{/if}
    {#if !readonly}<Button iconOnly variant="outlined" severity="secondary" icon={faSliders} ariaLabel={$t("participation.symbols.open")} title={$t("participation.symbols.open")} onClick={onSymbols} />{/if}
  </div>
{/if}
