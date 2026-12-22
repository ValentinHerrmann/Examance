<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  import LazyExerciseEditorModal from "#lib/components/exercises/LazyExerciseEditorModal.svelte";
  import { onMount, untrack } from "svelte";
  import type { ExerciseRecord, ExerciseScoreRecord, OmrScoreMeta } from "#lib/db/schema";
  import {
    applyAnswerKeyScore,
    applyMcCorrection,
    computeMcScore,
    restoreOriginalDetection,
    confirmDetection,
    type McCorrectionResult,
    type McQuestionType,
  } from "#lib/grading/mcScore";
  import { matchBoxesToOptions } from "#lib/grading/mcBoxOptions";
  import { renderMcCrop, type McCropLayers } from "#lib/grading/mcCropRender";
  import { mcCropKey, mcCropOptions } from "#lib/grading/mcItemPrefetch";
  import { t, translate } from "#lib/i18n";
  import { type McQueueCategory } from "#lib/grading/mcVerification";
  import { isScoreReviewed } from "#lib/grading/agentSuggestions";
  import { faArrowUpRightFromSquare, faCheck, faCircle } from "@fortawesome/free-solid-svg-icons";
  import { ConfirmDialog, Alert, Badge, Button, Icon, LinkButton } from "#lib/components/ui";
  import McCropPanel from "#lib/components/verify/McCropPanel.svelte";
  import McQuickBar from "#lib/components/verify/McQuickBar.svelte";
  import McOptionList from "#lib/components/verify/McOptionList.svelte";
  import { safeLocalStorage } from "#lib/utils/storage";
  import { isPlainShortcut } from "#lib/utils/shortcuts";

  interface StudentQueueItem {
    exerciseId: string;
    exerciseLabel: string;
    category: McQueueCategory;
    isReviewed: boolean;
  }

  interface Props {
    exercise: ExerciseRecord;
    studentLabel: string;
    submissionId?: string;
    studentTotal?: number;
    studentReviewed?: number;
    studentItems?: StudentQueueItem[];
    currentExerciseId?: string;
    scoreRecord?: ExerciseScoreRecord | null;
    scanPdfBytes?: Uint8Array | null;
    currentIndex?: number;
    totalItems?: number;
    neighbourRects?: Array<[number, number, number, number]>;
    /** Queue label (title + sub-letter for MC-group members); falls back to the exercise name. */
    exerciseLabel?: string;
    /** Binds the item when called and runs saves in call order: quick taps queue, never wait. */
    onSave: (
      exerciseId: string,
      selectedOptions: number[],
      score: number,
      omrMeta: OmrScoreMeta
    ) => Promise<void>;
    onNext: () => void;
    onPrev: () => void;
    onEndOfQueue?: () => void;
    onOpenGrading: () => void;
    onNavigateToItem?: (exerciseId: string, category: McQueueCategory) => void;
    /** The next item is loading: the card stays in place, dimmed and locked (its props may already name the next item). */
    busy?: boolean;
    /** A crop rendered ahead of time for this key, if any (issue #444). */
    cachedCrop?: (key: string) => McCropLayers | null;
    /** The exercise was edited in the editor dialog. */
    onExerciseSaved?: () => void;
  }

  let {
    exercise,
    studentLabel,
    submissionId = "",
    studentTotal = 1,
    studentReviewed = 0,
    studentItems = [],
    currentExerciseId = "",
    scoreRecord = null,
    scanPdfBytes = null,
    currentIndex = 0,
    totalItems = 0,
    neighbourRects = [],
    exerciseLabel = "",
    onSave,
    onNext,
    onPrev,
    onEndOfQueue = () => {},
    onOpenGrading,
    onNavigateToItem = () => {},
    busy = false,
    cachedCrop = () => null,
    onExerciseSaved = () => {},
  }: Props = $props();

  let editEx: ExerciseRecord | null = $state.raw(null);

  let isLastItem = $derived(currentIndex >= totalItems - 1);

  // Writable $derived: reset from scoreRecord whenever it changes, overridden locally by corrections.
  let selectedOptions: number[] = $derived(scoreRecord?.selectedOptions ?? []);
  let omrMeta: OmrScoreMeta | undefined = $derived(scoreRecord?.omrMeta);
  let cropDataUrl: string | null = $state(null);
  let cropMarkedUrl: string | null = $state(null);
  let loadingCrop = $state(false);
  let cropError = $state("");
  // Taps never wait for a save: `onSave` queues them in request order (the view).
  let confirming = $state(false);
  let cropEnlarged = $state(false);
  /** The last correction's save failed: shown above the options; another item clears it (#461). */
  // Reading both inputs makes a new item or a reloaded score clear the error.
  const resetOn = (..._inputs: unknown[]): string => "";
  let saveError = $derived(resetOn(scoreRecord, exercise.id));
  let editGeneration = 0;
  let cropRequestId = 0;
  let justRestored = $state(false);

  const OVERLAY_STORAGE_KEY = "bg_mc_verify_overlay";

  function loadOverlayPreference(): boolean {
    try {
      const stored = safeLocalStorage.getItem(OVERLAY_STORAGE_KEY);
      if (stored === null) return true;
      return stored !== "false";
    } catch {
      return true;
    }
  }

  function saveOverlayPreference(val: boolean): void {
    try {
      safeLocalStorage.setItem(OVERLAY_STORAGE_KEY, String(val));
    } catch {
      // safeLocalStorage catches errors, but outer try-catch guarantees safety
    }
  }

  let showOverlay: boolean = $state(loadOverlayPreference());

  function toggleOverlay() {
    showOverlay = !showOverlay;
    saveOverlayPreference(showOverlay);
  }

  let correctAnswers = $derived(exercise.correctAnswers ?? []);
  let questionType = $derived((exercise.questionType as McQuestionType) || "mc");
  // Each box carries its own reading (reasons, provisional verdict); a box/option mismatch is shown as such and not scored here, never mapped onto other options.
  let boxOptions = $derived(matchBoxesToOptions(exercise, omrMeta?.detections));
  let options = $derived(boxOptions.options);
  let mismatch = $derived(boxOptions.mismatch);
  let flaggedOptions = $derived(new Set(omrMeta?.flaggedOptions ?? []));
  let confidence = $derived(omrMeta?.confidence ?? "ambiguous");
  let source = $derived(omrMeta?.source ?? "omr");

  function scoreFor(selection: number[]): number {
    return computeMcScore(questionType, selection, correctAnswers, exercise.penalty ?? 0, exercise.maxPoints);
  }

  // The stored score is shown and confirmed as is (it may be hand-typed in a grading grid); only a toggle here recomputes it. A differing answer-key score is offered, never applied silently.
  let score: number = $derived(scoreRecord?.score ?? scoreFor(scoreRecord?.selectedOptions ?? []));
  let keyScore = $derived(mismatch ? null : scoreFor(selectedOptions));
  let keyScoreDiffers = $derived(keyScore !== null && Math.abs(keyScore - score) > 1e-9);

  // While the next item loads, its submissionId may already be here beside the old item's boxes: no key until all props match.
  let cropKey = $derived.by((): string | null => {
    if (busy) return null;
    return scanPdfBytes && exercise?.id ? mcCropKey(submissionId, exercise.id, omrMeta, neighbourRects) : "";
  });

  let lastLoadedCropKey = "";

  async function loadCrop(pdfBytes: Uint8Array, currentOmrMeta: OmrScoreMeta, key: string) {
    const thisRequestId = ++cropRequestId;
    cropError = "";
    const cached = cachedCrop(key);
    if (cached) {
      cropDataUrl = cached.plain;
      cropMarkedUrl = cached.marked;
      loadingCrop = false;
      return;
    }
    // The previous crop stays until the new one is ready, so the box keeps its size.
    loadingCrop = true;
    try {
      const url = await renderMcCrop(mcCropOptions(pdfBytes, exercise, currentOmrMeta, neighbourRects));
      if (thisRequestId !== cropRequestId) return;
      cropDataUrl = url.plain;
      cropMarkedUrl = url.marked;
    } catch (err: unknown) {
      if (thisRequestId !== cropRequestId) return;
      console.error("Failed to render crop:", err);
      cropError = translate("scanning.itemCard.cropRenderError");
    } finally {
      if (thisRequestId === cropRequestId) {
        loadingCrop = false;
      }
    }
  }

  /** Shows a correction at once and hands its save to `onSave` (it binds the item now and runs in order); a failed save puts the shown values back and says so (#461). */
  async function commit(next: McCorrectionResult): Promise<boolean> {
    const prev = { selectedOptions, omrMeta, score };
    const startedOn = itemKey;
    const generation = ++editGeneration;
    selectedOptions = next.nextSelectedOptions;
    omrMeta = next.nextOmrMeta;
    score = next.nextScore;
    saveError = "";
    try {
      await onSave(exercise.id, next.nextSelectedOptions, next.nextScore, next.nextOmrMeta);
      return true;
    } catch (err) {
      // Only on the same item; a later queued edit already shows newer values, so only the latest one rolls back.
      if (startedOn !== itemKey) return false;
      if (generation === editGeneration) ({ selectedOptions, omrMeta, score } = prev);
      saveError = translate("scanning.itemCard.saveFailed", { message: errorText(err) });
      return false;
    }
  }

  async function handleToggleOption(idx: number) {
    if (mismatch || confirming) return;
    await commit(
      applyMcCorrection(questionType, selectedOptions, idx, correctAnswers, exercise.penalty ?? 0, exercise.maxPoints, { omrMeta, storedScore: score })
    );
  }

  async function handleRestoreOriginal() {
    if (!omrMeta?.original || confirming) return;
    const res = restoreOriginalDetection(questionType, correctAnswers, exercise.penalty ?? 0, exercise.maxPoints, omrMeta);
    if (!res) return;
    // Back to the snapshot's stored score; if the answer key has changed since, the hint offers it.
    justRestored = true;
    setTimeout(() => {
      justRestored = false;
    }, 700);
    await commit(res);
  }

  async function handleConfirmAsCorrect() {
    if (confirming || mismatch) return;
    // The card stays frozen until it advances, so the confirmed record is the last one written for this item.
    confirming = true;
    const startedOn = itemKey;
    try {
      const saved = await commit(confirmDetection(selectedOptions, score, omrMeta));
      if (saved && startedOn === itemKey) (currentIndex < totalItems - 1 ? onNext : onEndOfQueue)();
    } finally {
      confirming = false;
    }
  }

  async function handleApplyKeyScore() {
    if (mismatch || confirming || !omrMeta || !keyScoreDiffers) return;
    await commit(applyAnswerKeyScore(questionType, selectedOptions, correctAnswers, exercise.penalty ?? 0, exercise.maxPoints, score, omrMeta));
  }

  let originalOptions = $derived(omrMeta?.original?.selectedOptions ?? null);
  let hasOriginal = $derived(originalOptions !== null);
  let isMatchesOriginal = $derived(
    hasOriginal &&
      originalOptions!.length === selectedOptions.length &&
      originalOptions!.every((o) => selectedOptions.includes(o))
  );

  // Mirrors computeMcVerificationStats' own isReviewed/isCorrected semantics exactly, so this badge can never drift from the calibration stats.
  type ReviewStatus = "unreviewed" | "confirmedUnchanged" | "manuallyCorrected";
  let reviewStatus = $derived.by((): ReviewStatus => {
    const reviewed = isScoreReviewed(omrMeta);
    if (!reviewed) return "unreviewed";
    return hasOriginal && !isMatchesOriginal ? "manuallyCorrected" : "confirmedUnchanged";
  });

  // Guards the two advance paths (Next button, → key) so an accidental keypress can't silently accept an untouched detection — the teacher must either review the item or explicitly confirm they want to skip it.
  let pendingAdvance: (() => void) | null = $state(null);

  function requestAdvance(action: () => void) {
    if (reviewStatus === "unreviewed") {
      pendingAdvance = action;
    } else {
      action();
    }
  }

  function handleConfirmAdvance() {
    const action = pendingAdvance;
    pendingAdvance = null;
    action?.();
  }

  function handleCancelAdvance() {
    pendingAdvance = null;
  }

  function formatOptionLabels(indices: number[]): string {
    if (indices.length === 0) return translate("scanning.itemCard.originalNone");
    return indices.map((i) => String.fromCharCode(65 + i)).join(", ");
  }

  function handleKeydown(e: KeyboardEvent) {
    // A dialog on top owns the keys; while the next item loads the props may already name it.
    if (busy || confirming || (cropEnlarged && cropDataUrl) || pendingAdvance !== null || editEx !== null) return;
    if (!isPlainShortcut(e, { allowRepeat: e.key === "ArrowLeft" || e.key === "ArrowRight" })) return;

    if (e.key >= "1" && e.key <= "9") {
      const idx = Number(e.key) - 1;
      if (idx < options.length && !mismatch) {
        e.preventDefault();
        handleToggleOption(idx);
      }
      return;
    }

    if (e.key === "c" || e.key === "C") {
      e.preventDefault();
      handleConfirmAsCorrect();
      return;
    }

    if (e.key === "o" || e.key === "O") {
      e.preventDefault();
      toggleOverlay();
      return;
    }

    if (e.key === "r" || e.key === "R") {
      if (hasOriginal && !isMatchesOriginal) {
        e.preventDefault();
        handleRestoreOriginal();
      }
      return;
    }

    if (e.key === "ArrowLeft") {
      if (currentIndex > 0) {
        e.preventDefault();
        onPrev();
      }
      return;
    }

    if (e.key === "ArrowRight") {
      e.preventDefault();
      requestAdvance(currentIndex < totalItems - 1 ? onNext : onEndOfQueue);
    }
  }

  // A new item closes the zoom dialog; a lingering flag would mute every shortcut.
  let itemKey = $derived(`${submissionId}:${exercise.id}`);
  $effect.pre(() => {
    if (itemKey) untrack(() => (cropEnlarged = false));
  });

  $effect.pre(() => {
    const key = cropKey;
    const pdfBytes = scanPdfBytes;
    const meta = omrMeta;
    untrack(() => {
      if (key !== null && key !== lastLoadedCropKey) {
        lastLoadedCropKey = key;
        if (pdfBytes && meta?.detections && key) {
          loadCrop(pdfBytes, meta, key);
        } else {
          cropRequestId++;
          cropEnlarged = false;
          cropDataUrl = null;
          cropMarkedUrl = null;
          cropError = "";
          loadingCrop = false;
        }
      }
    });
  });
</script>

<svelte:window onkeydown={handleKeydown} />

<div
  class="relative min-w-0 space-y-6 rounded-xl border border-line bg-surface-raised p-4 shadow-sm transition-opacity duration-150 @3xl:p-6 {busy ? 'opacity-60' : ''}"
  inert={busy}
  aria-busy={busy}
>
  {#if busy}
    <div class="absolute inset-x-0 top-0 m-0! h-1 animate-pulse rounded-t-xl bg-primary" aria-hidden="true"></div>
  {/if}
  <!-- Top Bar: Header & Counter -->
  <div class="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
    <div>
      <div class="text-sm font-semibold text-accent">
        {$t("scanning.itemCard.verificationLabel")} <span class="text-content font-bold">{studentLabel}</span>
        {#if studentTotal > 1}
          <Badge size="xs" class="ml-1 font-mono">{studentReviewed}/{studentTotal}</Badge>
        {/if}
      </div>
      <div class="mt-0.5 flex flex-wrap items-center gap-2">
        <h1 class="m-0 text-xl font-semibold text-content">
          <LinkButton onClick={() => (editEx = exercise)} class="text-content!">{exerciseLabel || exercise.name || exercise.title || $t("scanning.itemCard.defaultExerciseName")}</LinkButton>
        </h1>
        <Badge
          severity={reviewStatus === "confirmedUnchanged" ? "success" : reviewStatus === "manuallyCorrected" ? "warning" : "secondary"}
          class={justRestored ? "restore-pulse" : ""}
        >
          {#if reviewStatus === "confirmedUnchanged"}
            {$t("scanning.itemCard.statusConfirmedUnchanged")}
          {:else if reviewStatus === "manuallyCorrected"}
            {$t("scanning.itemCard.statusManuallyCorrected")}
          {:else}
            {$t("scanning.itemCard.statusUnreviewed")}
          {/if}
        </Badge>
      </div>
    </div>
    <div class="flex items-center gap-3">
      {#if totalItems > 0}
        <span class="text-xs text-muted font-mono">
          {$t("scanning.itemCard.itemCounter", { current: currentIndex + 1, total: totalItems })}
        </span>
      {/if}
      <Button variant="outlined" severity="secondary" size="sm" iconRight={faArrowUpRightFromSquare} onClick={onOpenGrading}>
        {$t("scanning.itemCard.canvasWorkspace")}
      </Button>
    </div>
  </div>

  {#if studentItems.length > 1}
    <div class="flex flex-wrap items-center gap-2 -mt-2">
      <span class="text-xs font-semibold text-muted">
        {$t("scanning.itemCard.otherItemsHeading")}
      </span>
      {#each studentItems as si}
        {@const isCurrent = si.exerciseId === currentExerciseId}
        {@const categoryLabelKey =
          si.category === "failed"
            ? "scanning.verify.queueFailed"
            : si.category === "unsure"
              ? "scanning.verify.queueUnsure"
              : "scanning.verify.queueOther"}
        <Button
          size="sm"
          variant="outlined"
          severity={isCurrent ? "primary" : "secondary"}
          disabled={isCurrent}
          title={$t(categoryLabelKey)}
          onClick={() => onNavigateToItem(si.exerciseId, si.category)}
        >
          <Icon icon={si.isReviewed ? faCheck : faCircle} class={si.isReviewed ? "" : "text-xs"} />
          <span class="max-w-40 truncate">{si.exerciseLabel}</span>
        </Button>
      {/each}
    </div>
  {/if}

  <div class="grid grid-cols-1 gap-6 @3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
    <McCropPanel
      {cropDataUrl}
      {cropMarkedUrl}
      {loadingCrop}
      {cropError}
      {showOverlay}
      hasMismatch={mismatch !== null}
      {omrMeta}
      {source}
      {confidence}
      exerciseName={exercise.name || ""}
      bind:enlarged={cropEnlarged}
      onToggleOverlay={toggleOverlay}
    />

    <!-- Right Column: Verification Controls & Options -->
    <div class="flex flex-col justify-between space-y-4">
      <div>
        <div class="mb-2 flex flex-wrap items-center justify-between gap-2">
          <div class="min-w-0">
            <span class="block text-sm font-semibold text-content">
              {$t("scanning.itemCard.confirmAnswers")}
            </span>
            <span class="text-xs text-muted">
              {$t("scanning.itemCard.markedBoxesHelp")}
            </span>
          </div>
          <span class="text-xs font-bold font-mono text-success-fg">
            {$t("scanning.itemCard.scoreLabel", { score, maxPoints: exercise.maxPoints })}
          </span>
        </div>

        {#if keyScoreDiffers && keyScore !== null}
          <div class="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <span class="min-w-0">{$t("scanning.itemCard.keyScoreDiffers", { stored: score, key: keyScore })}</span>
            <Button size="sm" variant="text" disabled={confirming} title={$t("scanning.itemCard.applyKeyScoreTooltip")} onClick={handleApplyKeyScore}>
              {$t("scanning.itemCard.applyKeyScore")}
            </Button>
          </div>
        {/if}

        {#if saveError}
          <Alert severity="danger" class="mb-3">{saveError}</Alert>
        {/if}
        {#if mismatch}
          <Alert severity="danger" class="mb-3">
            {$t("scanning.itemCard.optionMismatch", { boxes: mismatch.boxes, options: mismatch.options })}
          </Alert>
        {:else if confidence === "failed"}
          <Alert severity="danger" class="mb-3">{$t("scanning.itemCard.detectionFailed")}</Alert>
        {:else if confidence === "ambiguous"}
          <Alert severity="warning" class="mb-3">{$t("scanning.itemCard.ambiguousDetection")}</Alert>
        {/if}

        {#if hasOriginal && !isMatchesOriginal}
          <div class="mb-3 p-2 rounded-md bg-surface-inset border border-line text-xs text-muted">
            {$t("scanning.itemCard.originalDetected", { options: formatOptionLabels(originalOptions ?? []) })}
          </div>
        {/if}

        <McOptionList
          {options}
          {selectedOptions}
          {flaggedOptions}
          locked={mismatch !== null}
          unreviewed={reviewStatus === "unreviewed"}
          onToggleOption={handleToggleOption}
        />

        <p class="mt-2 text-xs text-muted pointer-coarse:hidden">
          {$t("scanning.itemCard.optionShortcutHint", { count: options.length })}
        </p>

        <div class="mt-4 flex flex-wrap items-center gap-2">
          <!-- Phones get Confirm and Previous/Next from the bottom bar. -->
          <span class="hidden @3xl:contents">
            <Button size="sm" severity="success" disabled={confirming || mismatch !== null} title={$t("scanning.itemCard.confirmDetectionTooltip")} onClick={handleConfirmAsCorrect}>
              {$t("scanning.itemCard.confirmDetection")}
            </Button>
          </span>
          {#if hasOriginal && !isMatchesOriginal}
            <Button size="sm" variant="outlined" severity="secondary" disabled={confirming} title={$t("scanning.itemCard.restoreOriginalTooltip")} onClick={handleRestoreOriginal}>
              {$t("scanning.itemCard.restoreOriginal")}
            </Button>
          {/if}
        </div>
      </div>

      <!-- Action Navigation Footer -->
      <div class="hidden items-center justify-between border-t border-line pt-4 @3xl:flex">
        <Button variant="outlined" severity="secondary" disabled={currentIndex <= 0 || confirming} onClick={onPrev}>
          {$t("scanning.itemCard.previous")}
        </Button>

        <Button disabled={confirming} onClick={() => requestAdvance(onNext)}>
          {isLastItem ? $t("scanning.itemCard.backToDashboard") : $t("scanning.itemCard.nextItem")}
        </Button>
      </div>
    </div>
  </div>

  <McQuickBar
    optionIndices={options.map((o) => o.index)}
    {selectedOptions}
    {flaggedOptions}
    locked={mismatch !== null}
    canGoBack={currentIndex > 0}
    {isLastItem}
    onToggleOption={handleToggleOption}
    onConfirm={handleConfirmAsCorrect}
    {onPrev}
    onNext={() => requestAdvance(onNext)}
    frozen={confirming}
  />
</div>

<ConfirmDialog
  open={pendingAdvance !== null}
  title={$t("scanning.itemCard.confirmAdvanceTitle")}
  message={$t("scanning.itemCard.confirmAdvanceMessage")}
  confirmText={$t("scanning.itemCard.confirmAdvanceProceed")}
  cancelText={$t("scanning.itemCard.confirmAdvanceCancel")}
  severity="danger"
  role="dialog"
  onConfirm={handleConfirmAdvance}
  onCancel={handleCancelAdvance}
/>

{#if editEx}
  <LazyExerciseEditorModal exercise={editEx} onClose={() => (editEx = null)} onSave={onExerciseSaved} />
{/if}

<style>
  @keyframes restore-pulse {
    0% {
      box-shadow: 0 0 0 0 color-mix(in srgb, var(--color-primary) 50%, transparent);
    }
    100% {
      box-shadow: 0 0 0 8px color-mix(in srgb, var(--color-primary) 0%, transparent);
    }
  }
  :global(.restore-pulse) {
    animation: restore-pulse 0.6s ease-out;
  }
</style>
