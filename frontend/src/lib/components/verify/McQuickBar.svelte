<script lang="ts">
  // The MC check's bar pinned to the bottom on phones (#444): one square toggle per option, Confirm, Previous and Next.
  import { t } from "#lib/i18n";
  import { faArrowLeft } from "@fortawesome/free-solid-svg-icons";
  import { Button } from "#lib/components/ui";

  interface Props {
    optionIndices: number[];
    selectedOptions: number[];
    flaggedOptions: Set<number>;
    /** A box/option mismatch: options and Confirm are locked; taps during a save are queued, never blocked. */
    locked: boolean;
    canGoBack: boolean;
    /** Confirm is saving and will advance: nothing else may act meanwhile. */
    frozen?: boolean;
    isLastItem: boolean;
    onToggleOption: (index: number) => void;
    onConfirm: () => void;
    onPrev: () => void;
    onNext: () => void;
  }

  let {
    optionIndices,
    selectedOptions,
    flaggedOptions,
    locked,
    canGoBack,
    frozen = false,
    isLastItem,
    onToggleOption,
    onConfirm,
    onPrev,
    onNext,
  }: Props = $props();
</script>

<!-- Local z-10: above the card's own content only, below the page-wide dropdown/modal/toast layers. -->
<div class="sticky bottom-0 z-10 -mx-4 -mb-4 space-y-2 rounded-b-xl border-t border-line bg-surface-raised px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] @3xl:hidden">
  <div class="flex flex-wrap gap-2">
    {#each optionIndices as idx (idx)}
      {@const letter = String.fromCharCode(65 + idx)}
      {@const isSelected = selectedOptions.includes(idx)}
      <button
        type="button"
        aria-pressed={isSelected}
        aria-label={$t("scanning.itemCard.checkboxLabel", { label: letter })}
        disabled={locked || frozen}
        onclick={() => onToggleOption(idx)}
        class="flex size-11 shrink-0 items-center justify-center rounded-md border font-mono text-base font-bold transition-colors duration-150 disabled:cursor-default disabled:opacity-50
          {isSelected ? 'border-primary bg-highlight text-content' : 'border-line bg-surface-sunken text-muted'}
          {flaggedOptions.has(idx) ? 'border-dashed border-warning' : ''}"
      >
        {letter}
      </button>
    {/each}
  </div>
  <div class="flex items-center gap-2">
    <Button variant="outlined" severity="secondary" icon={faArrowLeft} iconOnly ariaLabel={$t("scanning.itemCard.previous")} disabled={!canGoBack || frozen} onClick={onPrev} />
    <Button severity="success" class="min-w-0 flex-1" disabled={locked || frozen} onClick={onConfirm}>
      {$t("scanning.itemCard.confirmDetection")}
    </Button>
    <Button disabled={frozen} onClick={onNext}>
      {isLastItem ? $t("scanning.itemCard.backToDashboard") : $t("scanning.itemCard.nextItem")}
    </Button>
  </div>
</div>
