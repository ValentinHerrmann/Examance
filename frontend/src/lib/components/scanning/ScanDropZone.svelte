<script lang="ts">
  import { t } from "#lib/i18n";
  import { faFileArrowUp } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";

  interface Props {
    /** True while uploads are off (processing or grading outside Examance): drops are ignored. */
    disabled?: boolean;
    onFiles: (files: File[]) => void;
    /** A drop held no PDF. */
    onRejected?: () => void;
  }

  let { disabled = false, onFiles, onRejected }: Props = $props();

  // Counting enter/leave pairs avoids the flicker when the pointer crosses child elements.
  let depth = $state(0);
  let active = $derived(depth > 0 && !disabled);

  // A drop on an open dialog belongs to the dialog, never to the scan import behind it.
  const hasFiles = (e: DragEvent) => !!e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files") && !document.querySelector('[aria-modal="true"]');

  function onDragEnter(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth++;
  }
  function onDragLeave(e: DragEvent) {
    if (!hasFiles(e)) return;
    depth = Math.max(0, depth - 1);
  }
  function onDragOver(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = disabled ? "none" : "copy";
  }
  function onDrop(e: DragEvent) {
    if (!hasFiles(e)) return;
    e.preventDefault();
    depth = 0;
    if (disabled) return;
    const files = Array.from(e.dataTransfer?.files ?? []).filter((f) => f.type === "application/pdf" || /\.pdf$/i.test(f.name));
    if (files.length > 0) onFiles(files);
    else onRejected?.();
  }
</script>

<svelte:window ondragenter={onDragEnter} ondragleave={onDragLeave} ondragover={onDragOver} ondrop={onDrop} />

{#if active}
  <div aria-hidden="true" class="pointer-events-none fixed inset-0 flex items-center justify-center bg-backdrop p-4" style="z-index: var(--z-modal)">
    <div class="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-line-strong bg-surface-raised px-8 py-10 text-center text-lg text-content">
      <Icon icon={faFileArrowUp} class="text-4xl text-accent" />
      {$t("scanning.uploadPanel.dropHint")}
    </div>
  </div>
{/if}
