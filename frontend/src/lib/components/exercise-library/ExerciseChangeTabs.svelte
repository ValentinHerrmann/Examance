<script lang="ts" module>
  import type { LatexResourceFile } from "#lib/latex/resources";

  /** Where a previewed text's files come from: an exercise row the compiler loads them for, or inline bytes (a proposal's files). */
  export type PdfFiles = { ownerId: string } | { load: () => Promise<LatexResourceFile[]> };

  let instances = 0;
</script>

<script lang="ts">
  import { onDestroy, untrack, type Snippet } from "svelte";
  import { get } from "svelte/store";
  import { compileExercisePreview } from "#lib/latex/exercisePreview";
  import { pdfBytesToUrl } from "#lib/latex/pdfPreview";
  import { PRIORITY, PreviewCancelled, previewQueue } from "#lib/latex/previewQueue";
  import { effectiveLatexCompilation } from "#lib/stores/capabilities";
  import { sessionStore } from "#lib/stores/session";
  import { t, translate } from "#lib/i18n";
  import { Alert, Spinner, Switch, Tabs } from "#lib/components/ui";
  import PdfEmbedViewer from "#lib/components/PdfEmbedViewer.svelte";

  type Side = "merged" | "current";
  type Pdfs = { text: string; angabe: string; loesung: string };

  /** An exercise change in tabs (issue #251): LaTeX (the caller's diff or merge editor) | Angabe | Lösung. The PDFs compile the current merge lazily through the preview queue, again once the text changed; "Show current version" compiles the version it changes. */
  interface Props {
    /** Stable per row: cache slots and queue tasks. */
    id: string;
    name: string;
    /** What the PDFs print: the current merge, which starts as the incoming text. */
    latex: string;
    files: PdfFiles;
    /** The version it changes, for the comparison switch; null for an addition. */
    current?: { latex: string; files: PdfFiles } | null;
    /** Compiles in the background, behind the exam preview. */
    prefetch?: boolean;
    /** The LaTeX tab; without it only the PDFs show (a removal). */
    children?: Snippet;
  }

  let { id, name, latex, files, current = null, prefetch = false, children }: Props = $props();

  const owner = `exercise-tabs-${++instances}`;
  // Without a LaTeX tab no tab is open at first: nothing compiles until one is chosen (or the background queue gets to it).
  let tab = $state(untrack(() => (children ? "latex" : "")));
  let showCurrent = $state(false);
  let pdfs = $state.raw<Partial<Record<Side, Pdfs>>>({});
  let busy = $state.raw<Partial<Record<Side, boolean>>>({});
  let errors = $state.raw<Partial<Record<Side, string>>>({});
  /** The text each side is compiling, so a second request waits on it (bumped) instead of compiling again. */
  const running: Partial<Record<Side, string>> = {};

  let side = $derived<Side>(showCurrent && current ? "current" : "merged");
  let items = $derived([
    ...(children ? [{ id: "latex", label: $t("examSharing.merge.tabLatex") }] : []),
    { id: "angabe", label: $t("examSharing.merge.tabAngabe") },
    { id: "loesung", label: $t("examSharing.merge.tabLoesung") },
  ]);
  let shown = $derived(pdfs[side]);
  let url = $derived(tab === "loesung" ? shown?.loesung : shown?.angabe);

  const textOf = (s: Side) => (s === "current" ? (current?.latex ?? "") : latex);
  const filesOf = (s: Side) => (s === "current" ? current?.files : files) ?? files;

  async function ensure(s: Side, priority: number) {
    const text = textOf(s);
    if (pdfs[s]?.text === text) return;
    const taskId = `${owner}:${s}`;
    if (running[s] === text) {
      previewQueue.bump(taskId, priority);
      return;
    }
    running[s] = text;
    busy = { ...busy, [s]: true };
    errors = { ...errors, [s]: "" };
    const source = filesOf(s);
    try {
      const res = await previewQueue.enqueue({
        id: taskId,
        owner,
        priority,
        run: async () =>
          compileExercisePreview({
            cacheId: `merge:${id}:${s}`,
            name,
            latexBody: text,
            resourceOwnerId: "ownerId" in source ? source.ownerId : "",
            staged: false,
            files: "load" in source ? await source.load() : undefined,
            useLocal: effectiveLatexCompilation() === "local",
            key: get(sessionStore).sessionKey,
            solution: true,
          }),
      });
      if (running[s] !== text) return;
      const old = pdfs[s];
      if (old) [old.angabe, old.loesung].forEach((u) => URL.revokeObjectURL(u));
      pdfs = { ...pdfs, [s]: { text, angabe: pdfBytesToUrl(res.angabe.pdfBytes), loesung: pdfBytesToUrl(res.loesung.pdfBytes) } };
    } catch (err) {
      if (running[s] === text && !(err instanceof PreviewCancelled)) errors = { ...errors, [s]: err instanceof Error && err.message ? err.message : translate("examSharing.merge.pdfFailed") };
    } finally {
      if (running[s] === text) {
        running[s] = undefined;
        busy = { ...busy, [s]: false };
      }
    }
  }

  onDestroy(() => {
    previewQueue.cancel(owner);
    for (const p of Object.values(pdfs)) if (p) [p.angabe, p.loesung].forEach((u) => URL.revokeObjectURL(u));
  });

  // A PDF tab compiles what it shows, ahead of the background queue.
  $effect.pre(() => {
    const open = tab !== "latex" && tab !== "";
    const s = side;
    const text = textOf(s);
    untrack(() => {
      if (open && pdfs[s]?.text !== text) void ensure(s, PRIORITY.openExercise);
    });
  });

  $effect.pre(() => {
    const go = prefetch;
    untrack(() => {
      if (go) void ensure("merged", PRIORITY.exercise);
    });
  });
</script>

<div class="flex min-w-0 flex-col gap-2">
  <div class="flex flex-wrap items-end justify-between gap-2">
    <Tabs {items} value={tab} label={$t("examSharing.merge.tabsLabel")} onChange={(next) => (tab = next)} />
    {#if current && tab !== "latex" && tab !== ""}
      <Switch bind:checked={showCurrent} label={$t("examSharing.merge.showCurrent")} />
    {/if}
  </div>
  {#if tab === "latex"}
    {@render children?.()}
  {:else if tab}
    {#if busy[side] && url}
      <p class="m-0 flex items-center gap-1 text-sm text-muted"><Spinner /> {$t("examSharing.merge.compiling")}</p>
    {/if}
    {#if errors[side]}
      <Alert severity="danger">{$t("examSharing.merge.pdfFailed")} {errors[side]}</Alert>
    {/if}
    <div class="relative h-[60dvh] min-h-80 w-full">
      {#if url}
        <PdfEmbedViewer src={url} />
      {:else if busy[side]}
        <div class="flex h-full items-center justify-center gap-2 text-muted"><Spinner /> {$t("examSharing.merge.compiling")}</div>
      {/if}
    </div>
  {/if}
</div>
