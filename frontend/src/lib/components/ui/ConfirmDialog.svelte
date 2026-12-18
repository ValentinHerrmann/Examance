<script lang="ts">
  import type { Snippet } from "svelte";
  import Modal from "./Modal.svelte";
  import Button from "./Button.svelte";

  /** Confirm/cancel prompt. Destructive confirms use `severity="danger"`. `busy` = the action runs (spinner, nothing dismissable); `error` = it failed, shown inline while the dialog stays open. */
  interface Props {
    open?: boolean;
    title: string;
    /** Plain body text; `children` adds to it or replaces it. */
    message?: string;
    confirmText: string;
    cancelText: string;
    severity?: "primary" | "danger";
    busy?: boolean;
    error?: string;
    confirmDisabled?: boolean;
    /** `alertdialog` for destructive confirms; the legacy shim passes `dialog`. */
    role?: "dialog" | "alertdialog";
    onConfirm?: (() => void) | undefined;
    onCancel?: (() => void) | undefined;
    /** Escape and the close button, when they mean something else than the cancel button; defaults to `onCancel`. */
    onDismiss?: () => void;
    /** Extra controls under the message, e.g. an option for the confirmed action. */
    children?: Snippet;
    /** Passed to `Modal`: above every other dialog. */
    topmost?: boolean;
  }

  let {
    open = false,
    title,
    message = "",
    confirmText,
    cancelText,
    severity = "primary",
    busy = false,
    error = "",
    confirmDisabled = false,
    role = "alertdialog",
    onConfirm = undefined,
    onCancel = undefined,
    onDismiss = undefined,
    children,
    topmost = false,
  }: Props = $props();
</script>

<Modal {open} {topmost} size="small" {title} {role} {error} closeOnEscape={!busy} onClose={busy ? undefined : () => (onDismiss ?? onCancel)?.()}>
  {#if message}<p class="m-0 whitespace-pre-line leading-normal text-muted">{message}</p>{/if}
  {#if children}<div class={message ? "mt-4" : ""}>{@render children()}</div>{/if}

  {#snippet footer()}
    <Button variant="text" severity="secondary" disabled={busy} onClick={() => onCancel?.()}>{cancelText}</Button>
    <Button variant="solid" {severity} loading={busy} disabled={busy || confirmDisabled} onClick={() => onConfirm?.()}>
      {confirmText}
    </Button>
  {/snippet}
</Modal>
