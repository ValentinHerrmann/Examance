<script lang="ts">
  // One score row of the grading panel, for an exercise or one of its parts (issue #187): click to make it the stamp target (shown by the row's style alone), type a score (clamped to [0, max]), reset it; a flat list row slim enough for the 11rem panel (issue #328).
  import type { Snippet } from "svelte";
  import { t } from "#lib/i18n";
  import { faCommentDots, faTriangleExclamation, faXmark } from "@fortawesome/free-solid-svg-icons";
  import AgentBadge from "./AgentBadge.svelte";
  import { Icon, controlClass, controlSmClass } from "#lib/components/ui";
  import { gradingStore } from "#lib/grading/gradingStore";
  import { reviewStore } from "#lib/grading/reviewStore";
  import { clampedScore } from "#lib/grading/scoreInput";

  interface Props {
    label: Snippet;
    value: number | null | undefined;
    max: number;
    /** Shown after the slash; defaults to `max`. */
    maxLabel?: number;
    active: boolean;
    manual: boolean;
    /** One row in little room (the score card's stepper): the label never wraps under the field. */
    compact?: boolean;
    /** A part row: indented and smaller. */
    nested?: boolean;
    /** Not typed (the score follows from the parts); the reason is its tooltip. */
    readonlyReason?: string;
    /** False hides the reset button (an MC score is reset in the MC check, never here). */
    resettable?: boolean;
    /** The student's stored scores are still loading: the field is read-only (not disabled, so a focused field keeps its focus across a student switch), since the load would overwrite a typed value (#461). */
    loading?: boolean;
    warning?: string;
    inputId?: string;
    /** Item key of this row in a grading review (issue #226): an objection shows as a badge that opens the review dialog. */
    reviewKey?: string;
    ariaLabel?: string;
    /** Enter in the score field: the stepper moves on to the next target (issue #330). */
    onEnter?: () => void;
    /** An AI agent suggested this score (issue #361): badge with its note; `onConfirm` while it is not confirmed yet. */
    agent?: { note?: string; confirmed: boolean; onConfirm: () => void };
    onSelect: () => void;
    onValue: (value: number | null) => void;
    onReset: () => void;
  }

  let { label, value, max, maxLabel, active, manual, compact = false, nested = false, readonlyReason, resettable = true, loading = false, warning, inputId, reviewKey, ariaLabel, onEnter, agent, onSelect, onValue, onReset }: Props = $props();

  function handleInput(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    // Half-typed text ("1." in Chrome) reads as "" with badInput: keep the stored score instead of clearing it.
    if (input.validity.badInput) return;
    const next = clampedScore(input.value, max);
    if (next) onValue(next.write);
  }

  let objected = $derived(Boolean(reviewKey && $reviewStore.thread?.objections[reviewKey]?.trim()));

  // Flat list row (the list draws the dividers); the stamp target gets an accent bar and highlight instead of a frame, so no width goes to borders or padding (issue #328).
  const base = "relative flex cursor-pointer items-center gap-1 py-1 pr-0.5 transition-colors pointer-coarse:min-h-11 pointer-coarse:py-0";
  let surface = $derived(nested ? "bg-surface-sunken" : "bg-surface-raised");
  // Literal class strings per row kind, so Tailwind sees them; the field holds "2,25" beside Chrome's spin buttons.
  const PAD = { nested: "pl-4 text-sm", compact: "pl-1", row: "pl-2" } as const;
  const FIELD = { nested: "w-14!", compact: "w-14! font-bold", row: "w-14! font-bold" } as const;
  /** An MC score is never typed: no spin buttons, only as wide as its digits, so the link to the MC check fits beside it. */
  const LOCKED_WIDTH = ["w-8!", "w-10!", "w-13!"] as const;
  let locked = $derived(`px-0.5! font-bold [appearance:textfield] ${LOCKED_WIDTH[Math.min(Math.max(String(value ?? "").length - 3, 0), 2)]}`);
  function kindOf(): keyof typeof PAD {
    if (nested) return "nested";
    return compact ? "compact" : "row";
  }
  let kind = $derived(kindOf());
</script>

<!-- A group, not a button: the row holds an input and buttons, which a button role may not contain. Enter on the row itself still selects it. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  class="{base} {PAD[kind]} {active ? 'bg-highlight' : `${surface} hover:bg-surface-inset`}"
  onclick={onSelect}
  role="group"
  tabindex="0"
  aria-current={active ? "true" : undefined}
  title={active ? $t("grading.scoreEntry.stampTarget") : undefined}
  onkeydown={(e) => { if (e.target === e.currentTarget && (e.key === "Enter" || e.key === " ")) onSelect(); }}
>
  {#if active}<span class="absolute inset-y-0 left-0 w-1 bg-primary" aria-hidden="true"></span>{/if}
  <div class="flex min-w-0 flex-1 items-center gap-1 leading-tight {compact ? 'overflow-hidden whitespace-nowrap' : 'flex-wrap'}">
    {@render label()}
    {#if manual}
      <span class="size-1.5 shrink-0 rounded-full bg-warning" title={$t("grading.scoreEntry.manualEdit")}></span>
    {/if}
    {#if warning}
      <Icon icon={faTriangleExclamation} class="text-xs text-warning-fg" label={warning} />
    {/if}
    {#if agent}
      {@const hint = [agent.confirmed ? $t("grading.agent.confirmed") : $t("grading.agent.unconfirmed"), agent.note ? $t("grading.agent.note", { note: agent.note }) : ""].filter(Boolean).join(" · ")}
      <AgentBadge confirmed={agent.confirmed} title={agent.confirmed ? hint : `${$t("grading.agent.badgeHint")} · ${hint}`} onConfirm={agent.onConfirm} />
    {/if}
    {#if objected}
      <button
        type="button"
        class="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning/20 px-1.5 py-0.5 text-xs font-semibold text-warning-fg md:px-1 pointer-coarse:min-h-11"
        title={$t("review.thread.objection")}
        onclick={(e) => { e.stopPropagation(); reviewStore.patch({ dialog: "items" }); }}
      >
        <Icon icon={faCommentDots} /><span class="md:sr-only">{$t("review.thread.objection")}</span>
      </button>
    {/if}
  </div>

  <input
    id={inputId}
    type="number"
    step="0.25"
    min="0"
    {max}
    placeholder="–"
    aria-label={ariaLabel}
    value={value ?? ""}
    readonly={!!readonlyReason || loading}
    title={loading && !$gradingStore.scoresLoadFailed ? $t("grading.scoreEntry.scoresLoading") : readonlyReason}
    onclick={(e) => {
      // A read-only total lets the click reach the row, which then selects the exercise's first part.
      if (!readonlyReason) e.stopPropagation();
    }}
    oninput={handleInput}
    onkeydown={(e) => {
      if (e.key !== "Enter" || !onEnter) return;
      e.preventDefault();
      e.stopPropagation();
      onEnter();
    }}
    class="{controlClass} {controlSmClass} {readonlyReason && !resettable ? locked : `${FIELD[kind]} px-1!`} shrink-0 text-right pointer-coarse:my-0.5 read-only:border-transparent read-only:bg-transparent read-only:shadow-none pointer-coarse:min-h-11 pointer-coarse:text-base"
  />
  <span class="{compact ? '' : 'w-6'} shrink-0 text-xs whitespace-nowrap text-muted">/{maxLabel ?? max}</span>
  <!-- Narrow slot (on touch its hit area reaches back over the maximum), hidden while there is nothing to reset, so the inputs stay aligned; a compact row leaves resetting to the list. -->
  {#if !compact}
  <button
    type="button"
    class="flex size-6 shrink-0 pointer-coarse:-ml-5 pointer-coarse:h-11 pointer-coarse:w-11 pointer-coarse:justify-end pointer-coarse:pr-1.5 items-center justify-center rounded text-xs text-muted hover:bg-surface-inset hover:text-content focus-visible:outline-2 focus-visible:outline-primary {(value == null && !manual) || !resettable || loading ? 'invisible' : ''}"
    title={$t("grading.scoreEntry.resetTitle")}
    aria-label={$t("grading.scoreEntry.resetTitle")}
    onclick={(e) => { e.stopPropagation(); onReset(); }}
  >
    <Icon icon={faXmark} />
  </button>
  {/if}
</div>
