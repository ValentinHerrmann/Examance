<script lang="ts">
  import type { Snippet } from "svelte";
  import InfoTip from "#lib/components/help/InfoTip.svelte";

  /** Label + control + optional hint/error. Without `forId` an id is generated and passed to children. */
  interface Props {
    label?: string | undefined;
    forId?: string | undefined;
    hint?: string | undefined;
    /** A longer explanation behind an info icon next to the label (keeps the form short). */
    info?: string | undefined;
    error?: string | undefined;
    required?: boolean;
    /** Dense forms: small label, tighter gap (pair with `controlCompactClass`). */
    compact?: boolean;
    class?: string;
    /** `describedBy` (hint or error id) and `invalid` go on the control; a control that does not set them itself gets them from the field. */
    children?: Snippet<[{ id: string; describedBy: string | undefined; invalid: boolean }]>;
  }

  let {
    label = undefined,
    forId = undefined,
    hint = undefined,
    info = undefined,
    error = undefined,
    required = false,
    compact = false,
    class: className = "",
    children,
  }: Props = $props();

  const generated = `field-${Math.random().toString(36).slice(2, 10)}`;
  let id = $derived(forId ?? generated);
  let root: HTMLElement | undefined = $state();
  let describedBy = $derived.by(() => {
    if (error) return `${id}-error`;
    return hint ? `${id}-hint` : undefined;
  });
  let invalid = $derived(!!error);

  // Controls built from a bare `{id}` still get the hint, error and required state read out.
  $effect(() => {
    const control = Array.from(root?.querySelectorAll<HTMLElement>("[id]") ?? []).find((el) => el.id === id);
    if (!control) return;
    const set = (name: string, value: string | undefined) => {
      if (value === undefined) {
        if (control.dataset[`field${name}`]) control.removeAttribute(`aria-${name}`);
      } else if (!control.hasAttribute(`aria-${name}`) || control.dataset[`field${name}`]) {
        control.setAttribute(`aria-${name}`, value);
        control.dataset[`field${name}`] = "1";
      }
    };
    set("describedby", describedBy);
    set("invalid", invalid ? "true" : undefined);
    if (control.matches("input, select, textarea")) set("required", required ? "true" : undefined);
  });
</script>

<div bind:this={root} class="flex min-w-0 flex-col {compact ? 'gap-1' : 'gap-1.5'} {className}">
  {#if label}
    <div class="flex min-w-0 items-center gap-1">
      <label class="{compact ? 'text-xs' : 'text-sm'} font-medium text-content" for={id}
        >{label}{#if required}<span class="ml-0.5 text-danger-fg" aria-hidden="true">*</span>{/if}</label
      >
      <!-- The negative margin cancels the button's extra height, so a label with ⓘ is as high as one without and inputs in a row line up. -->
      {#if info}<InfoTip text={info} class={compact ? "-my-1 pointer-coarse:-my-3.5" : "-my-0.5 pointer-coarse:-my-3"} />{/if}
    </div>
  {/if}
  {@render children?.({ id, describedBy, invalid })}
  {#if error}
    <p id="{id}-error" class="m-0 text-sm text-danger-fg" role="alert">{error}</p>
  {:else if hint}
    <p id="{id}-hint" class="m-0 text-sm text-muted">{hint}</p>
  {/if}
</div>
