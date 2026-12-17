<script lang="ts">
  import type { Snippet } from "svelte";
  import type { HTMLAnchorAttributes, HTMLButtonAttributes } from "svelte/elements";
  import type { IconDefinition } from "@fortawesome/free-solid-svg-icons";
  import { faSpinner } from "@fortawesome/free-solid-svg-icons";
  import Icon from "./Icon.svelte";

  type Variant = "solid" | "outlined" | "text";
  type Severity = "primary" | "secondary" | "success" | "info" | "warning" | "danger" | "contrast";

  /** The single button recipe (Artemis spec): `variant` x `severity`. With `href` it renders an <a>. One primary button per view; destructive actions confirm first; links navigate, buttons act. */
  interface Props extends Omit<HTMLButtonAttributes & HTMLAnchorAttributes, "class" | "type" | "title" | "disabled" | "onclick" | "children"> {
    variant?: Variant;
    severity?: Severity;
    size?: "sm" | "md" | "lg";
    type?: "button" | "submit" | "reset";
    href?: string | undefined;
    icon?: IconDefinition | undefined;
    iconRight?: IconDefinition | undefined;
    /** Round icon-only button. Requires `ariaLabel`. */
    iconOnly?: boolean;
    disabled?: boolean;
    loading?: boolean;
    /** Spins the icon without disabling the button (a status shown as an icon). */
    spin?: boolean;
    /** Toggle buttons: sets aria-pressed and the selected colours. */
    pressed?: boolean | undefined;
    block?: boolean;
    title?: string | undefined;
    ariaLabel?: string | undefined;
    onClick?: ((event: MouseEvent) => void) | undefined;
    class?: string;
    children?: Snippet;
  }

  let {
    variant = "solid",
    severity = "primary",
    size = "md",
    type = "button",
    href = undefined,
    icon = undefined,
    iconRight = undefined,
    iconOnly = false,
    disabled = false,
    loading = false,
    spin = false,
    pressed = undefined,
    block = false,
    title = undefined,
    ariaLabel = undefined,
    onClick = undefined,
    class: className = "",
    children,
    ...rest
  }: Props = $props();

  // Full literal class strings only: Tailwind v4 cannot see interpolated names like `bg-${severity}`.
  const solid: Record<Severity, string> = {
    primary: "border-transparent bg-primary text-primary-contrast",
    secondary: "border-transparent bg-surface-inset text-content",
    success: "border-transparent bg-success text-success-contrast",
    info: "border-transparent bg-info text-info-contrast",
    warning: "border-transparent bg-warning text-warning-contrast",
    danger: "border-transparent bg-danger text-danger-contrast",
    contrast: "border-transparent bg-content text-surface-raised",
  };
  const outlined: Record<Severity, string> = {
    primary: "border-primary bg-transparent text-accent",
    secondary: "border-line-strong bg-transparent text-content",
    success: "border-success bg-transparent text-success-fg",
    info: "border-info bg-transparent text-info-fg",
    warning: "border-warning bg-transparent text-warning-fg",
    danger: "border-danger bg-transparent text-danger-fg",
    contrast: "border-content bg-transparent text-content",
  };
  const text: Record<Severity, string> = {
    primary: "border-transparent bg-transparent text-accent",
    secondary: "border-transparent bg-transparent text-muted hover:text-content",
    success: "border-transparent bg-transparent text-success-fg",
    info: "border-transparent bg-transparent text-info-fg",
    warning: "border-transparent bg-transparent text-warning-fg",
    danger: "border-transparent bg-transparent text-danger-fg",
    contrast: "border-transparent bg-transparent text-content",
  };
  const variants: Record<Variant, Record<Severity, string>> = { solid, outlined, text };

  // `sm` is for dense desktop toolbars; coarse pointers (iPad, phones) are lifted to 44px either way.
  const sizes = {
    sm: "min-h-8 gap-1.5 px-2.5 py-1.5 text-sm pointer-coarse:min-h-11",
    md: "min-h-10 gap-2 px-3 py-2 text-base pointer-coarse:min-h-11",
    lg: "min-h-12 gap-2 px-4 py-2.5 text-lg",
  };
  const iconSizes = {
    sm: "size-8 text-sm pointer-coarse:size-11",
    md: "size-10 text-base pointer-coarse:size-11",
    lg: "size-12 text-lg",
  };

  // Hover/press tint with 5% / 10% of the button's own text colour: one rule for every severity and theme.
  const base =
    "relative inline-flex shrink-0 cursor-pointer items-center justify-center overflow-hidden border " +
    "font-normal text-center no-underline select-none transition-colors " +
    "after:pointer-events-none after:absolute after:inset-0 after:bg-current after:opacity-0 " +
    "hover:after:opacity-5 active:after:opacity-10 " +
    "disabled:cursor-not-allowed disabled:opacity-60 disabled:after:opacity-0 " +
    "aria-disabled:cursor-not-allowed aria-disabled:opacity-60 aria-disabled:after:opacity-0 " +
    "aria-pressed:border-primary aria-pressed:bg-highlight-strong aria-pressed:text-on-highlight";

  // Rest carries button attributes, or anchor ones (`download`, `target`, ...) when `href` is set.
  let buttonRest = $derived(rest as HTMLButtonAttributes);
  let anchorRest = $derived(rest as HTMLAnchorAttributes);
  // An icon-only button has no text: its tip stands in for a missing label, and a dev build says so.
  let accessibleName = $derived(ariaLabel ?? (iconOnly ? title : undefined));
  $effect(() => {
    if (import.meta.env.DEV && iconOnly && !accessibleName && !(rest as Record<string, unknown>)["aria-labelledby"]) console.warn("Button iconOnly needs ariaLabel (or title).");
  });
  let isDisabled = $derived(disabled || loading);
  let shape = $derived(iconOnly ? `rounded-full p-0 ${iconSizes[size]}` : `rounded-md ${sizes[size]}`);
  let classes = $derived(`${base} ${variants[variant][severity]} ${shape} ${block ? "w-full" : ""} ${className}`);
  let leadingIcon = $derived(loading ? faSpinner : icon);
</script>

{#if href !== undefined}
  <!-- A disabled link has no href: not focusable, not followable. -->
  <a
    href={isDisabled ? undefined : href}
    role={isDisabled ? "link" : undefined}
    aria-disabled={isDisabled ? "true" : undefined}
    aria-label={accessibleName}
    aria-busy={loading ? "true" : undefined}
    {title}
    class={classes}
    {...anchorRest}
    onclick={(event) => (isDisabled ? event.preventDefault() : onClick?.(event))}
  >
    {#if leadingIcon}<Icon icon={leadingIcon} spin={loading || spin} />{/if}
    {#if !iconOnly}{@render children?.()}{/if}
    {#if iconRight && !iconOnly}<Icon icon={iconRight} />{/if}
  </a>
{:else}
  <button
    {type}
    {title}
    aria-label={accessibleName}
    aria-busy={loading ? "true" : undefined}
    aria-pressed={pressed === undefined ? undefined : pressed ? "true" : "false"}
    disabled={isDisabled}
    class={classes}
    {...buttonRest}
    onclick={(event) => (isDisabled ? undefined : onClick?.(event))}
  >
    {#if leadingIcon}<Icon icon={leadingIcon} spin={loading || spin} />{/if}
    {#if !iconOnly}{@render children?.()}{/if}
    {#if iconRight && !iconOnly}<Icon icon={iconRight} />{/if}
  </button>
{/if}
