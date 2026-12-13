<script lang="ts">
  // The MC check's detailed answer rows: text, reading notes and correctness per box.
  import type { McBoxOption } from "#lib/grading/mcBoxOptions";
  import { unescapeLatex } from "#lib/latex/scoreParser";
  import { t } from "#lib/i18n";

  interface Props {
    options: McBoxOption[];
    selectedOptions: number[];
    flaggedOptions: Set<number>;
    /** Saving: checkboxes are briefly disabled. */
    disabled: boolean;
    /** Box/option mismatch: rows can't be toggled. */
    locked: boolean;
    /** Shows the provisional verdict of ambiguous boxes until the item is reviewed. */
    unreviewed: boolean;
    onToggleOption: (index: number) => void;
  }

  let { options, selectedOptions, flaggedOptions, disabled, locked, unreviewed, onToggleOption }: Props = $props();
</script>

<div class="space-y-2">
  {#each options as opt (opt.index)}
    {@const idx = opt.index}
    {@const isSelected = selectedOptions.includes(idx)}
    {@const isFlagged = flaggedOptions.has(idx)}
    {@const letter = String.fromCharCode(65 + idx)}
    {@const provisional = opt.bubble?.detectedState === "ambiguous" ? opt.bubble.provisional : undefined}
    <div
      role="button"
      tabindex={locked ? -1 : 0}
      aria-disabled={locked}
      onclick={() => onToggleOption(idx)}
      onkeydown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onToggleOption(idx);
        }
      }}
      class="w-full flex items-center justify-between gap-3 rounded-md border px-3 py-2.5 text-left text-sm transition-all duration-150 select-none pointer-coarse:min-h-11
        {locked ? 'cursor-default' : 'cursor-pointer'}
        {isSelected ? 'border-primary bg-highlight font-semibold' : 'border-line bg-surface-sunken hover:border-line-strong'}
        {isFlagged ? 'border-dashed border-warning' : ''}"
    >
      <div class="flex items-center gap-3 flex-1 min-w-0">
        <input
          type="checkbox"
          checked={isSelected}
          disabled={disabled || locked}
          aria-label={$t("scanning.itemCard.checkboxLabel", { label: letter })}
          onclick={(e) => {
            e.stopPropagation();
            onToggleOption(idx);
          }}
          class="size-5 shrink-0 cursor-pointer rounded-sm accent-primary pointer-events-auto"
        />
        <span class="font-mono text-xs text-muted font-bold">{letter}.</span>
        <span class="flex min-w-0 flex-col">
          <span class="text-content wrap-break-word @3xl:truncate {opt.text === null ? 'italic' : ''}">
            {opt.text === null ? $t("scanning.itemCard.boxWithoutOption") : unescapeLatex(opt.text)}
          </span>
          {#each opt.bubble?.reasons ?? [] as reason}
            <span class="text-xs font-normal text-warning-fg">{$t(`scanning.itemCard.reason.${reason}`)}</span>
          {/each}
          {#if unreviewed && provisional !== undefined}
            <span class="text-xs font-normal text-warning-fg">
              {provisional
                ? $t("scanning.itemCard.provisionalTicked")
                : $t("scanning.itemCard.provisionalNotTicked")}
            </span>
          {/if}
        </span>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        {#if opt.text !== null && isSelected}
          <span class={opt.isCorrect ? "text-success-fg font-bold text-xs" : "text-danger-fg font-bold text-xs"}>
            {opt.isCorrect ? $t("scanning.itemCard.correct") : $t("scanning.itemCard.incorrect")}
          </span>
        {:else if opt.isCorrect}
          <span class="text-muted text-xs">{$t("scanning.itemCard.keyCorrect")}</span>
        {/if}
        {#if isFlagged}
          <span class="text-warning-fg font-bold text-xs" title={$t("scanning.itemCard.flaggedTitle")}>?</span>
        {/if}
      </div>
    </div>
  {/each}
</div>
