<script lang="ts" module>
  let instances = 0;
</script>

<script lang="ts">
  import { onDestroy, onMount } from "svelte";
  import { get } from "svelte/store";
  import { faArrowsRotate } from "@fortawesome/free-solid-svg-icons";
  import { apiErrorMessage } from "#lib/api/client";
  import type { ExamMergePreviewData } from "#lib/api/examSharing";
  import { buildExamItems } from "#lib/exam/examContext";
  import { compileExamSheet, prepareExamSources } from "#lib/exam/examPreview";
  import { examCacheId, versionsOf } from "#lib/exam/versions";
  import { loadMergePreviewCompileContext } from "#lib/grading/omrTemplatePrep";
  import { pdfBytesToUrl } from "#lib/latex/pdfPreview";
  import { PRIORITY, PreviewCancelled, previewQueue } from "#lib/latex/previewQueue";
  import type { LatexResourceFile } from "#lib/latex/resources";
  import { effectiveLatexCompilation } from "#lib/stores/capabilities";
  import { sessionStore } from "#lib/stores/session";
  import { t, translate } from "#lib/i18n";
  import { Alert, Badge, Button, Select, Spinner, Tabs } from "#lib/components/ui";
  import PdfEmbedViewer from "#lib/components/PdfEmbedViewer.svelte";

  /** The compiled exam as the current ticks and merges would leave it (issue #251): compiles on open, then turns stale on a change until refreshed. Both sheets go through the preview queue first, ahead of the exercises. */
  interface Props {
    /** The merged exam for the current choice; null when nothing is chosen. */
    load: () => Promise<ExamMergePreviewData | null>;
    /** Changes with every tick or merge: the shown PDFs turn stale. */
    choiceKey: string;
    /** An exam proposal part's files, which no exercise row holds. */
    partFiles?: (partId: string) => Promise<LatexResourceFile[]>;
    /** Once the exam's sheets are queued (or failed): the dialog's exercise previews may queue behind them. */
    onQueued?: () => void;
  }

  let { load, choiceKey, partFiles, onQueued }: Props = $props();

  const owner = `exam-merge-${++instances}`;
  let angabeUrl = $state<string | null>(null);
  let loesungUrl = $state<string | null>(null);
  let busy = $state(false);
  let error = $state("");
  let empty = $state(false);
  let compiledKey = $state<string | null>(null);
  let versions = $state.raw<{ id: string; label: string }[]>([]);
  let versionId = $state("");
  let queuedOnce = false;
  let seq = 0;

  let sheet = $state<"angabe" | "loesung">("angabe");
  let sheets = $derived([
    { id: "angabe", label: $t("examSharing.merge.tabAngabe") },
    { id: "loesung", label: $t("examSharing.merge.tabLoesung") },
  ]);
  let shownUrl = $derived(sheet === "angabe" ? angabeUrl : loesungUrl);

  let stale = $derived(compiledKey !== null && compiledKey !== choiceKey);

  function notifyQueued() {
    if (queuedOnce) return;
    queuedOnce = true;
    onQueued?.();
  }

  function setUrl(which: "angabe" | "loesung", bytes: Uint8Array | null) {
    const old = which === "angabe" ? angabeUrl : loesungUrl;
    if (old) URL.revokeObjectURL(old);
    const url = bytes ? pdfBytesToUrl(bytes) : null;
    if (which === "angabe") angabeUrl = url;
    else loesungUrl = url;
  }

  async function refresh() {
    const mine = ++seq;
    previewQueue.cancel(owner);
    const key = choiceKey;
    busy = true;
    error = "";
    try {
      const data = await load();
      if (mine !== seq) return;
      compiledKey = key;
      empty = !data;
      if (!data) {
        setUrl("angabe", null);
        setUrl("loesung", null);
        return;
      }
      versions = versionsOf(data.detail.exam).map((v) => ({ id: v.id, label: v.label }));
      if (!versions.some((v) => v.id === versionId)) versionId = versions[0]?.id ?? "";
      const ctx = await loadMergePreviewCompileContext(data, versionId || null, partFiles);
      const useLocal = effectiveLatexCompilation() === "local";
      const src = await prepareExamSources({ ...ctx, examItems: buildExamItems(ctx.exercises, ctx.mcGroups), key: get(sessionStore).sessionKey }, useLocal);
      if (mine !== seq) return;
      // Its own slot: a dry run never stands in for the exam's printed sheets.
      const id = `merge:${examCacheId(ctx.exam)}`;
      const angabe = previewQueue.enqueue({ id: `${owner}:angabe`, owner, priority: PRIORITY.examAngabe, run: () => compileExamSheet(src, id, "angabe", useLocal) });
      const loesung = previewQueue.enqueue({ id: `${owner}:loesung`, owner, priority: PRIORITY.examLoesung, run: () => compileExamSheet(src, id, "loesung", useLocal) });
      loesung.catch(() => {});
      notifyQueued();
      const a = await angabe;
      if (mine === seq) setUrl("angabe", a.pdfBytes);
      const l = await loesung;
      if (mine === seq) setUrl("loesung", l.pdfBytes);
    } catch (err) {
      if (mine === seq && !(err instanceof PreviewCancelled)) error = apiErrorMessage(err, err instanceof Error && err.message ? `${translate("examSharing.merge.previewFailed")} ${err.message}` : translate("examSharing.merge.previewFailed"));
    } finally {
      if (mine === seq) busy = false;
      notifyQueued();
    }
  }

  onMount(() => void refresh());

  onDestroy(() => {
    seq++;
    previewQueue.cancel(owner);
    setUrl("angabe", null);
    setUrl("loesung", null);
  });
</script>

<!-- Fills the height its layout column gives it: a content-sized parent would shrink the PDF to a strip (issue #210). -->
<section class="flex h-full min-h-0 min-w-0 flex-col gap-2" aria-label={$t("examSharing.merge.tabPreview")}>
  <div class="flex flex-wrap items-center gap-2">
    <h3 class="m-0 text-base font-semibold text-content">{$t("examSharing.merge.previewHeading")}</h3>
    {#if versions.length > 1}
      <Select size="sm" bind:value={versionId} aria-label={$t("examSharing.merge.versionSelect")} onchange={() => void refresh()}>
        {#each versions as v (v.id)}<option value={v.id}>{$t("examSharing.merge.version", { label: v.label })}</option>{/each}
      </Select>
    {/if}
    {#if stale && !busy}
      <Badge severity="warning">{$t("examSharing.merge.stale")}</Badge>
    {/if}
    <Button size="sm" variant="outlined" severity={stale ? "primary" : "secondary"} icon={faArrowsRotate} loading={busy} disabled={busy} onClick={() => void refresh()}>
      {$t("examSharing.merge.refresh")}
    </Button>
  </div>
  {#if stale && !busy}<p class="m-0 text-sm text-muted">{$t("examSharing.merge.staleHint")}</p>{/if}
  {#if error}
    <Alert severity="danger">{error}</Alert>
  {/if}
  <Tabs items={sheets} value={sheet} label={$t("examSharing.merge.tabsLabel")} onChange={(id) => (sheet = id === "loesung" ? "loesung" : "angabe")} />
  <div class="relative min-h-80 w-full flex-1 overflow-hidden rounded-md border border-line bg-surface-sunken">
    {#if shownUrl}
      <PdfEmbedViewer src={shownUrl} />
    {:else if empty}
      <p class="m-0 flex h-full items-center justify-center p-4 text-center text-sm text-muted">{$t("examSharing.merge.nothingChosen")}</p>
    {:else if !error}
      <p class="m-0 flex h-full items-center justify-center gap-2 text-sm text-muted"><Spinner /> {$t("examSharing.merge.compiling")}</p>
    {/if}
  </div>
</section>
