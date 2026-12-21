<script lang="ts">
  import { parseDecimal } from "#lib/utils/parseDecimal";
  import type { Snippet } from "svelte";
  import { controlClass, controlSmClass } from "#lib/components/ui";

  interface Props {
    value?: string;
    max: number;
    /** Blur and change both commit, so a save may run twice for one edit. */
    onCommit: () => void;
    /** Not typable (an MC score the MC check owns); the reason is its tooltip. */
    readonlyReason?: string;
    /** Accessible name when no visible label names the field. */
    label?: string;
    /** Cell classes, e.g. a status tint. */
    class?: string;
    /** Extra controls after "/ max" (e.g. a status menu). */
    children?: Snippet;
  }

  let { value = $bindable(), max, onCommit, readonlyReason, label = undefined, class: className = "", children }: Props = $props();

  let invalid = $derived.by(() => {
    // No fallback on the bindable: the grid binds rows it has not filled yet, and binding undefined to a prop with a fallback throws.
    if (!value) return false;
    const num = parseDecimal(value);
    return num === null || num < 0 || num > max;
  });

  // Enter/ArrowDown and ArrowUp move between the score fields of the same table body.
  function handleKeyDown(e: KeyboardEvent) {
    const down = e.key === "Enter" || e.key === "ArrowDown";
    if (!down && e.key !== "ArrowUp") return;
    e.preventDefault();
    const input = e.currentTarget as HTMLInputElement;
    const fields = Array.from(input.closest("tbody")?.querySelectorAll<HTMLInputElement>("input[data-score-input]") ?? []);
    const next = fields[fields.indexOf(input) + (down ? 1 : -1)];
    next?.focus();
    next?.select();
  }
</script>

<td class="whitespace-nowrap {className}">
  <!-- A fixed box for the field: `controlClass` is full width, which would push "/ max" and the extras into the next column. -->
  <div class="flex items-center gap-1.5">
    <span class="w-24 shrink-0">
      <input
        type="text"
        data-score-input
        aria-label={label}
        bind:value
        readonly={!!readonlyReason}
        title={readonlyReason}
        class="{controlClass} {controlSmClass} text-right font-semibold"
        aria-invalid={invalid ? "true" : undefined}
        placeholder="-"
        onkeydown={handleKeyDown}
        onblur={onCommit}
        onchange={onCommit}
      />
    </span>
    <span class="text-sm text-muted">/ {max}</span>
    {@render children?.()}
  </div>
</td>
