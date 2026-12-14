<script lang="ts">
  // The MC check's scan crop (#444): a readable strip that scrolls sideways on phones, tap to enlarge with zoom and pan.
  import type { OmrScoreMeta } from "#lib/db/schema";
  import { t } from "#lib/i18n";
  import { Alert, Modal, Switch } from "#lib/components/ui";
  import ZoomableImage from "#lib/components/ZoomableImage.svelte";

  interface Props {
    cropDataUrl: string | null;
    /** The same crop with the OMR overlay, stacked on top of the plain one. */
    cropMarkedUrl: string | null;
    loadingCrop: boolean;
    cropError: string;
    showOverlay: boolean;
    /** Box/option mismatch: no overlay switch, since the marks can't be mapped to options. */
    hasMismatch: boolean;
    omrMeta: OmrScoreMeta | undefined;
    source: NonNullable<OmrScoreMeta["source"]>;
    confidence: NonNullable<OmrScoreMeta["confidence"]>;
    exerciseName: string;
    /** The zoom dialog is open; the card mutes its shortcuts meanwhile. */
    enlarged?: boolean;
    onToggleOverlay: () => void;
  }

  let {
    cropDataUrl,
    cropMarkedUrl,
    loadingCrop,
    cropError,
    showOverlay,
    hasMismatch,
    omrMeta,
    source,
    confidence,
    exerciseName,
    enlarged = $bindable(false),
    onToggleOverlay,
  }: Props = $props();

  let alt = $derived($t("scanning.itemCard.scanCropAlt", { name: exerciseName }));
</script>

<div class="flex min-w-0 flex-col items-center justify-center rounded-md border border-line bg-surface-sunken p-3 @3xl:min-h-80 @3xl:p-4">
  <div class="mb-2 flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs font-medium text-muted">
    <div class="flex flex-wrap items-center gap-2">
      <span>{$t("scanning.itemCard.scanCrop")}</span>
      {#if !hasMismatch}
        <Switch
          checked={showOverlay}
          label={$t("scanning.itemCard.overlayToggleLabel")}
          title={showOverlay ? $t("scanning.itemCard.hideOverlayTooltip") : $t("scanning.itemCard.showOverlayTooltip")}
          class="text-sm"
          onChange={() => onToggleOverlay()}
        />
      {/if}
    </div>
    <span class="min-w-0 text-xs text-muted">
      {$t("scanning.itemCard.sourceConfidence", {
        source: $t(`scanning.itemCard.sourceLabel.${source}`),
        confidence: $t(`scanning.itemCard.confidenceLabel.${confidence}`),
      })}
    </span>
  </div>
  {#if omrMeta?.alignmentUncertain}
    <Alert severity="warning" class="mb-2 w-full">{$t("scanning.itemCard.alignmentUncertainWarning")}</Alert>
  {/if}
  {#if omrMeta?.templateMismatch}
    <Alert severity="warning" class="mb-2 w-full">{$t("scanning.itemCard.templateMismatchWarning")}</Alert>
  {/if}

  {#if loadingCrop && !cropDataUrl}
    <div class="animate-pulse py-12 text-xs text-muted">{$t("scanning.itemCard.renderingCrop")}</div>
  {:else if cropError}
    <div class="py-12 text-xs text-danger-fg">{cropError}</div>
  {:else if cropDataUrl}
    <!-- Phones keep a readable width and scroll sideways; a tap opens the zoomable copy. -->
    <div class="relative w-full overflow-x-auto rounded-md border border-line bg-surface-raised">
      <button
        type="button"
        class="relative block w-full min-w-xl cursor-zoom-in transition-opacity duration-150 @3xl:min-w-0 {loadingCrop ? 'opacity-40' : ''}"
        aria-label={`${alt} – ${$t("scanning.itemCard.enlargeCrop")}`}
        title={$t("scanning.itemCard.enlargeCrop")}
        onclick={() => (enlarged = true)}
      >
        <img src={cropDataUrl} {alt} class="max-h-[70dvh] w-full object-contain" />
        {#if cropMarkedUrl}
          <!-- Same geometry as the plain crop, stacked on top; toggling only fades it. -->
          <img
            src={cropMarkedUrl}
            alt=""
            aria-hidden="true"
            class="pointer-events-none absolute inset-0 h-full w-full object-contain transition-opacity duration-150 {showOverlay
              ? 'opacity-100'
              : 'opacity-0'}"
          />
        {/if}
      </button>
      {#if loadingCrop}
        <!-- The previous crop stays in place, dimmed, until the new one is drawn: no layout jump. -->
        <div class="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span class="animate-pulse rounded-md bg-surface-raised px-2 py-1 text-xs text-muted">{$t("scanning.itemCard.renderingCrop")}</span>
        </div>
      {/if}
    </div>
  {:else}
    <div class="py-12 text-center text-xs text-muted italic">
      {$t("scanning.itemCard.noCrop")}
    </div>
  {/if}
</div>

<Modal open={enlarged && cropDataUrl !== null} size="large" tall title={$t("scanning.itemCard.scanCrop")} onClose={() => (enlarged = false)}>
  {#if cropDataUrl}
    <ZoomableImage src={showOverlay && cropMarkedUrl ? cropMarkedUrl : cropDataUrl} {alt} />
  {/if}
</Modal>
