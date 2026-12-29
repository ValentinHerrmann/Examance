<script lang="ts">
  import { faCheck, faCircleExclamation, faSpinner } from "@fortawesome/free-solid-svg-icons";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import { t } from "#lib/i18n";
  import type { AutosaveStatus } from "#lib/utils/autosave";

  /** The one save status of a self-saving form (`utils/autosave.ts`, issue #228), for a card or tab header: an icon whose tip holds the words, so its width never changes (issue #358); a failure also shows its text, so it is never missed. */
  interface Props {
    status: AutosaveStatus;
    class?: string;
  }

  let { status, class: className = "" }: Props = $props();

  const looks = {
    pending: { icon: faSpinner, iconClass: "text-muted!", key: "common.saving" },
    saving: { icon: faSpinner, iconClass: "text-muted!", key: "common.saving" },
    saved: { icon: faCheck, iconClass: "text-success-fg!", key: "common.saved" },
    invalid: { icon: faCircleExclamation, iconClass: "text-danger-fg!", key: "common.saveInvalid" },
    error: { icon: faCircleExclamation, iconClass: "text-danger-fg!", key: "common.saveFailed" },
  } as const;

  let look = $derived(status.state === "idle" ? null : looks[status.state]);
  let failed = $derived(status.state === "error" || status.state === "invalid");
  let text = $derived(look ? $t(look.key, { message: status.error }) : "");
</script>

<span class="inline-flex min-w-0 items-center {failed ? '' : 'shrink-0'} {className}">
  {#if look}<InfoTip {text} icon={look.icon} iconClass={look.iconClass} spin={look.icon === faSpinner} />{/if}
  {#if failed}<span class="ms-1 min-w-0 text-sm text-danger-fg" aria-hidden="true">{text}</span>{/if}
  <span class="sr-only" role="status">{text}</span>
</span>
