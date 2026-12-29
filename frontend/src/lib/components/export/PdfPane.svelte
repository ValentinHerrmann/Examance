<script lang="ts">
  import PdfEmbedViewer from "#lib/components/PdfEmbedViewer.svelte";

  /** The preview box of an exported PDF (export page), shown once the PDF exists. */
  let { url }: { url: string } = $props();
</script>

<div class="h-72 overflow-hidden rounded-md border border-line bg-surface-inset lg:h-[28rem]">
  <PdfEmbedViewer src={url} />
</div>
