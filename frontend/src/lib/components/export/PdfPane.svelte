<script lang="ts">
  import PdfEmbedViewer from "#lib/components/PdfEmbedViewer.svelte";
  import { Spinner } from "#lib/components/ui";

  /** The preview box of an exported PDF (export page): busy, the PDF, or one line of text. */
  interface Props {
    busy: boolean;
    busyText: string;
    url: string | null;
    empty?: string;
  }

  let { busy, busyText, url, empty = "" }: Props = $props();
</script>

<div class="flex-1 overflow-hidden rounded-md border border-line bg-surface-inset {busy || url ? 'min-h-72 lg:min-h-[28rem] 2xl:min-h-0' : 'min-h-24'}">
  {#if busy}
    <div class="flex h-full items-center justify-center gap-2 p-4 text-center text-sm text-muted"><Spinner />{busyText}</div>
  {:else if url}
    <PdfEmbedViewer src={url} />
  {:else if empty}
    <div class="flex h-full items-center justify-center p-4 text-center text-sm text-muted">{empty}</div>
  {/if}
</div>
