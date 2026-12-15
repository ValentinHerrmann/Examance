<script lang="ts">
  import type { Snippet } from "svelte";
  import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";
  import { locale } from "#lib/i18n";
  import Icon from "./Icon.svelte";

  /** One choice as a bordered tile (icon, title, one short line), highlighted while selected: a radio of a group, or with `type="checkbox"` an on/off setting. The one look of setting choices (Settings, Exam and Print steps, Send to students, exports). */
  interface Props {
    /** `checkbox`: an on/off setting of its own; `name`/`value` are then optional. */
    type?: "radio" | "checkbox";
    name?: string;
    value?: string;
    checked: boolean;
    title: string;
    /** The short grey line under the title. */
    text?: string | undefined;
    icon?: IconDefinition | undefined;
    disabled?: boolean;
    /** `compact`: smaller padding and text, for tiles side by side in a dense card. */
    compact?: boolean;
    /** `dense`: title only, one row (the Layout step's `LayoutChoiceRow`, which shows the explanation once below its group); implies `compact`. */
    dense?: boolean;
    /** Id of the element that explains the choice (`aria-describedby`). */
    describedby?: string;
    onchange?: (event: Event) => void;
    /** The new state of a checkbox tile (or `true` when a radio tile is chosen). */
    onToggle?: (on: boolean) => void;
    onclick?: (event: MouseEvent) => void;
    /** For choices saved asynchronously or behind a dialog: the click is cancelled and the tile follows `checked` once the caller commits, so a failed save shows the old choice (#472). Never for a state that changes inside the click: the browser restores the old input after a cancelled click, over Svelte's update. */
    onRequest?: (on: boolean) => void;
    /** After the title, e.g. an `InfoTip`. */
    titleExtra?: Snippet;
    /** Pointer or keyboard focus entered (true) or left (false) the tile, e.g. to stress its part in the Layout step's preview. */
    onHighlight?: (on: boolean) => void;
    /** Keyboard focus or a click entered the tile: the Layout preview moves to its page (a hover only stresses). */
    onShow?: () => void;
    class?: string;
  }

  let { type = "radio", name, value, checked, title, text = undefined, icon = undefined, disabled = false, compact = false, dense = false, describedby = undefined, onchange, onToggle, onclick, onRequest, titleExtra, onHighlight, onShow, class: className = "" }: Props = $props();

  function focused() {
    onHighlight?.(true);
    onShow?.();
  }

  function clicked(event: MouseEvent) {
    onclick?.(event);
    if (!onRequest) return;
    event.preventDefault();
    if (type === "checkbox" || !checked) onRequest(type === "checkbox" ? !checked : true);
  }

  function changed(event: Event) {
    onchange?.(event);
    onToggle?.((event.currentTarget as HTMLInputElement).checked);
  }
</script>

<!-- `lang` lets long German words hyphenate instead of overflowing a narrow tile. -->
<label
  lang={$locale}
  class="flex h-full min-w-0 rounded-md border border-line-strong bg-surface-sunken has-[:checked]:border-primary has-[:checked]:bg-highlight {dense
    ? 'items-center gap-2 px-2.5 py-2'
    : compact
      ? 'items-start gap-2 p-2.5'
      : 'items-start gap-3 p-4'} {disabled ? 'cursor-not-allowed opacity-60' : 'cursor-pointer hover:border-line-hover'} {className}"
  onpointerenter={onHighlight && (() => onHighlight(true))}
  onpointerleave={onHighlight && (() => onHighlight(false))}
  onfocusin={onHighlight || onShow ? focused : undefined}
  onfocusout={onHighlight && (() => onHighlight(false))}
>
  <input class="shrink-0 cursor-[inherit] accent-primary {dense ? '' : 'mt-0.5'} {compact || dense ? 'size-4' : 'size-5'}" {type} {name} {value} {checked} {disabled} aria-describedby={describedby} onchange={changed} onclick={clicked} />
  <span class="min-w-0 flex-1">
    <span class="flex flex-wrap items-center gap-x-1.5 font-medium break-words hyphens-auto text-content {compact || dense ? 'text-sm' : 'text-base'}">
      {#if icon}<Icon {icon} class="shrink-0 text-muted" />{/if}<span class="min-w-0">{title}</span>{@render titleExtra?.()}
    </span>
    {#if text && !dense}<span class="block break-words hyphens-auto text-muted {compact ? 'mt-0.5 text-xs' : 'mt-1 text-sm'}">{text}</span>{/if}
  </span>
</label>
