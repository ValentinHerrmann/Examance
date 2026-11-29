<script lang="ts">
  import { faCheck, faCircleExclamation, faSpinner } from "@fortawesome/free-solid-svg-icons";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import { t } from "#lib/i18n";
  import type { AutosaveStatus } from "#lib/utils/autosave";

  /** The one save status of a self-saving form (`utils/autosave.ts`, issue #228), for a card or tab header: an icon whose tip holds the words, so its width never changes (issue #358). */
  interface Props {
    status: AutosaveStatus;
    class?: string;
  }

  let { status, class: className = "" }: Props = $props();

  const looks = {
    pending: { icon: faSpinner, iconClass: "text-muted!", key: "common.saving" },
    saving: { icon: faSpinner, iconClass: "text-muted!", key: "common.saving" },
    saved: { icon: faCheck, iconClass: "text-success-fg!", key: "common.saved" },
    error: { icon: faCircleExclamation, iconClass: "text-danger-fg!", key: "common.saveFailed" },
  } as const;

  let look = $derived(status.state === "idle" ? null : looks[status.state]);
  let text = $derived(look ? $t(look.key, { message: status.error }) : "");
</script>

<span class="inline-flex shrink-0 items-center {className}">
  {#if look}<InfoTip {text} icon={look.icon} iconClass={look.iconClass} spin={look.icon === faSpinner} label={text} />{/if}
  <span class="sr-only" role="status">{text}</span>
</span>
