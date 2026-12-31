<script lang="ts">
  /** On the example exam's scan page: two booklets to import by hand (issue #608, lib/demo/sampleScans.ts). */
  import { faDownload, faFileImport } from "@fortawesome/free-solid-svg-icons";
  import { Alert, Button } from "#lib/components/ui";
  import { loadSampleScans, SAMPLE_EXAM_ID, SAMPLE_FILES, SAMPLE_MISSING_BELOW } from "#lib/demo/sampleScans";
  import { t } from "#lib/i18n";

  interface Props {
    examId: string;
    /** Papers with a scan so far; the offer ends when all are there. */
    scanned: number;
    disabled: boolean;
    onFiles: (files: File[]) => void;
  }

  let { examId, scanned, disabled, onFiles }: Props = $props();

  let loading = $state(false);

  async function importSamples() {
    loading = true;
    try {
      onFiles(await loadSampleScans());
    } finally {
      loading = false;
    }
  }

  function downloadSamples() {
    for (const { name, url } of SAMPLE_FILES) {
      const link = document.createElement("a");
      link.href = url;
      link.download = name;
      link.click();
    }
  }
</script>

{#if examId === SAMPLE_EXAM_ID && scanned < SAMPLE_MISSING_BELOW}
  <Alert severity="info" title={$t("demo.scan.title")} class="my-2 xl:my-4">
    {$t("demo.scan.body")}
    {#snippet actions()}
      <Button size="sm" icon={faFileImport} {disabled} {loading} onClick={importSamples}>{$t("demo.scan.use")}</Button>
      <Button variant="outlined" severity="secondary" size="sm" icon={faDownload} onClick={downloadSamples}>{$t("demo.scan.download")}</Button>
    {/snippet}
  </Alert>
{/if}
