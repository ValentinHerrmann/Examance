<script lang="ts">
  /** Tap grid for one mark (issue #375): grades 1–6 (with visual tendencies), 15–0 points or the scheme's symbols; raw points take a number field. Big targets for phones in the classroom. */
  import { t } from "#lib/i18n";
  import { TextInput } from "#lib/components/ui";
  import type { GradeItemScale, GradeTendency, GradingScheme } from "#lib/db/schema";
  import { valueChoices, type ValueChoice } from "#lib/gradebook/scales";
  import { parseDecimal } from "#lib/utils/parseDecimal";

  interface Props {
    scale: Exclude<GradeItemScale, "course">;
    scheme: GradingScheme;
    value?: number;
    symbol?: string;
    maxPoints?: number;
    /** `sm`: one dense row for the list view. */
    size?: "sm" | "lg";
    disabled?: boolean;
    label: string;
    tendency?: GradeTendency;
    onPick: (mark: { value?: number; symbol?: string; tendency?: GradeTendency }) => void;
  }

  let { scale, scheme, value = undefined, symbol = undefined, maxPoints = undefined, tendency = undefined, size = "lg", disabled = false, label, onPick }: Props = $props();

  let choices = $derived(valueChoices(scale, scheme));
  let typed = $state("");
  let typedFor = $state<number | undefined>(undefined);
  let invalid = $state(false);

  const selected = (c: ValueChoice) => (c.symbol !== undefined ? c.symbol === symbol : c.value === value && c.tendency === tendency);

  function pick(c: ValueChoice) {
    // A second tap on the chosen mark clears it.
    if (selected(c)) onPick({});
    else onPick(c.symbol !== undefined ? { symbol: c.symbol } : { value: c.value, tendency: c.tendency });
  }

  function commitTyped() {
    if (typed.trim() === "") {
      invalid = false;
      if (value !== undefined) onPick({});
      return;
    }
    const n = parseDecimal(typed);
    invalid = n === null || n < 0 || (maxPoints !== undefined && n > maxPoints);
    if (!invalid && n !== null && n !== value) onPick({ value: n });
  }

  $effect.pre(() => {
    const v = value;
    if (v !== typedFor) {
      typedFor = v;
      typed = v === undefined ? "" : String(v);
    }
  });
</script>

{#if scale === "raw"}
  <div class="flex items-center gap-2">
    <TextInput
      bind:value={typed}
      size={size === "sm" ? "sm" : "md"}
      inputmode="decimal"
      class={size === "sm" ? "w-20" : "w-28 text-lg"}
      aria-label={label}
      {invalid}
      {disabled}
      onchange={commitTyped}
      onkeydown={(e: KeyboardEvent) => e.key === "Enter" && commitTyped()}
    />
    <span class="text-muted">/ {maxPoints ?? "?"}</span>
    {#if invalid}<span class="text-sm text-danger-fg">{$t("gradebook.entry.invalidPoints")}</span>{/if}
  </div>
{:else}
  <div role="group" aria-label={label} class="flex flex-wrap {size === 'sm' ? 'gap-1' : 'gap-2'}">
    {#each choices as c (c.label)}
      <button
        type="button"
        class="cursor-pointer rounded-md border font-semibold tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-50 {size === 'sm'
          ? 'min-w-9 px-2 py-1 text-sm pointer-coarse:min-h-11 pointer-coarse:min-w-11'
          : 'min-h-12 min-w-14 px-3 text-lg'} {selected(c) ? 'border-primary bg-primary text-primary-contrast' : 'border-line bg-surface-raised hover:bg-surface-inset text-content'}"
        aria-pressed={selected(c)}
        {disabled}
        onclick={() => pick(c)}>{c.label}</button
      >
    {/each}
  </div>
{/if}
