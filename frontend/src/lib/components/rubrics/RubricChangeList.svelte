<script lang="ts">
  /** The changes of one `diffRubric`, grouped by grade: with *selected* each has a checkbox (taking changes into a sheet use, #437), without it a read-only preview (updating a library copy, #477). */
  import { t } from "#lib/i18n";
  import { Checkbox } from "#lib/components/ui";
  import type { RubricChange } from "#lib/gradebook/rubricDiff";

  interface Props {
    changes: readonly RubricChange[];
    /** Title of a grade by id (the newer version's, else the older one's). */
    titleOf: (gradeId: string) => string;
    /** Label of a change; undefined falls back to the sheet-use wording. */
    labelOf?: (change: RubricChange) => string | undefined;
    selected?: ReadonlySet<string>;
    /** Shown ticked and locked (e.g. everything under a mode switch). */
    locked?: (change: RubricChange) => boolean;
    disabled?: boolean;
    onToggle?: (key: string, on: boolean) => void;
  }

  let { changes, titleOf, labelOf, selected, locked, disabled = false, onToggle }: Props = $props();

  let groups = $derived.by(() => {
    const out: { id: string; title: string; changes: RubricChange[] }[] = [{ id: "", title: $t("gradebook.resync.sheetWide"), changes: [] }];
    for (const change of changes) {
      const id = change.gradeId ?? "";
      let group = out.find((g) => g.id === id);
      if (!group) {
        group = { id, title: titleOf(id), changes: [] };
        out.push(group);
      }
      group.changes.push(change);
    }
    return out.filter((g) => g.changes.length);
  });

  const label = (change: RubricChange) => labelOf?.(change) ?? $t(`gradebook.resync.kinds.${change.kind}`, { title: change.title });

  function detail(change: RubricChange): string {
    if (change.kind === "rowWeight") return `${change.from} → ${change.to}`;
    if (change.fields?.length) return change.fields.map((f) => $t(`gradebook.resync.fields.${f}`)).join(", ");
    return "";
  }
</script>

{#each groups as group (group.id)}
  <fieldset class="m-0 flex min-w-0 flex-col gap-1 border-0 p-0">
    <legend class="mb-1 text-sm font-semibold">{group.title}</legend>
    {#each group.changes as change (change.key)}
      <div class="flex min-w-0 flex-wrap items-baseline gap-x-2">
        {#if selected}
          <Checkbox
            checked={selected.has(change.key) || !!locked?.(change)}
            disabled={disabled || !!locked?.(change)}
            onChange={(on) => onToggle?.(change.key, on)}
            label={label(change)}
          />
        {:else}
          <span class="text-sm">{label(change)}</span>
        {/if}
        {#if detail(change)}<span class="text-xs text-muted">{detail(change)}</span>{/if}
        {#if change.adjusted}<span class="text-xs text-warning-fg">{$t("gradebook.resync.adjusted")}</span>{/if}
      </div>
    {/each}
  </fieldset>
{/each}
