<script lang="ts">
  import { t } from "#lib/i18n";
  import { faFileArrowUp } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";
  import InfoTip from "#lib/components/help/InfoTip.svelte";

  interface Props {
    isProcessing?: boolean;
    /** The reason uploads are off (an exam graded outside Examance); shown next to the greyed-out button. */
    disabledReason?: string;
    onFiles: (files: File[]) => void;
    /** `outlined` once uploading is no longer the page's main task. */
    variant?: "solid" | "outlined";
  }

  let { isProcessing = false, disabledReason = "", onFiles, variant = "solid" }: Props = $props();
  const inputId = $props.id();
  const looks = { solid: "border-transparent bg-primary text-primary-contrast", outlined: "border-primary bg-transparent text-accent" };

  function onChange(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = "";
    if (files.length > 0) onFiles(files);
  }
</script>

<div class="flex flex-wrap items-center gap-2">
  {#if disabledReason}<span class="text-sm text-muted">{disabledReason}</span>{/if}
  <input type="file" id={inputId} multiple accept="application/pdf" onchange={onChange} disabled={isProcessing || !!disabledReason} class="peer sr-only" />
  <label
    for={inputId}
    class="inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-md border px-4 py-2 font-normal {looks[variant]} peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-disabled:cursor-not-allowed peer-disabled:opacity-60 pointer-coarse:min-h-11"
  >
    <Icon icon={faFileArrowUp} />
    {$t("scanning.uploadPanel.selectFiles")}
  </label>
  <InfoTip text={$t("help.tips.pseudonymQr")} topic="scanning" />
</div>
