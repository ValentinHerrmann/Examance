<script lang="ts">
  /** Puts a stored scan's pages into their slots by hand (issue #381): tap a scanned page, then its slot; "Apply" rewrites the scan once and reads its MC answers again. Opened through `open`. */
  import { get } from "svelte/store";
  import { t, translate } from "#lib/i18n";
  import { Alert, Button, Modal, Spinner } from "#lib/components/ui";
  import ScanPageTile from "./ScanPageTile.svelte";
  import { sessionStore } from "#lib/stores/session";
  import { versionCandidatesLoader } from "#lib/grading/omrTemplatePins";
  import { renderPdfPages } from "#lib/pdf/renderPages";
  import { loadScanForRearrange, rearrangeScan, SplitRefused } from "#lib/scan/scanActions";
  import { arrangementOf, movePage, sameArrangement, slotCountOf, type Arrangement } from "#lib/scan/pageArrangement";
  import { errorText } from "#lib/utils/errorText";

  interface Props {
    examId: string;
    /** After a successful apply, with the message to show. */
    onDone: (message: string) => void;
  }

  let { examId, onDone }: Props = $props();

  let target = $state.raw<{ id: string; label: string } | null>(null);
  let loading = $state(false);
  let busy = $state(false);
  let error = $state("");
  let thumbs = $state.raw<string[]>([]);
  let initial = $state.raw<Arrangement | null>(null);
  let arr = $state.raw<Arrangement | null>(null);
  let picked = $state<number | null>(null);
  let loadSeq = 0;

  const messageOf = (err: unknown) => (err instanceof SplitRefused ? translate(err.key, err.params) : translate("scanning.rearrange.error", { message: errorText(err) }));

  /** Opens the dialog for submission *id*; *label* names the student in the title. */
  export async function open(id: string, label: string): Promise<void> {
    const seq = ++loadSeq;
    target = { id, label };
    error = "";
    thumbs = [];
    initial = arr = null;
    picked = null;
    loading = true;
    try {
      const session = get(sessionStore);
      const scan = await loadScanForRearrange(examId, id, { key: session.sessionKey, fallbackKey: session.fallbackSessionKey });
      // The template's page count decides the slots; without one, the placeholders do.
      const templates = await versionCandidatesLoader(examId, session.sessionKey ?? session.fallbackSessionKey ?? null)(scan.versionId).catch(() => null);
      const templatePages = templates?.candidates[0]?.payload.pages.length ?? 0;
      const pages = await renderPdfPages(scan.bytes, 1);
      if (seq !== loadSeq) return;
      thumbs = pages.map((p) => p.url);
      initial = arr = arrangementOf(scan.placeholders, slotCountOf(templatePages, scan.placeholders));
    } catch (err) {
      if (seq === loadSeq) error = messageOf(err);
    } finally {
      if (seq === loadSeq) loading = false;
    }
  }

  function close() {
    loadSeq++;
    target = null;
  }

  function pick(source: number) {
    picked = picked === source ? null : source;
  }

  function place(slot: number) {
    if (picked === null || !arr) return;
    arr = movePage(arr, picked, slot);
    picked = null;
  }

  async function apply() {
    if (!target || !arr) return;
    busy = true;
    error = "";
    try {
      const session = get(sessionStore);
      const result = await rearrangeScan(examId, target.id, arr, { key: session.sessionKey, fallbackKey: session.fallbackSessionKey });
      const done = translate(result.reread ? "scanning.rearrange.success" : "scanning.rearrange.successNoReread");
      const missing = result.missing.length ? ` ${translate("scanning.rearrange.stillMissing", { pages: result.missing.join(", ") })}` : "";
      close();
      onDone(done + missing);
    } catch (err) {
      error = messageOf(err);
    } finally {
      busy = false;
    }
  }

  let unchanged = $derived(!arr || !initial || sameArrangement(arr, initial));
</script>

<Modal open={target !== null} size="large" tall title={target ? $t("scanning.rearrange.title", { label: target.label }) : ""} {error} onClose={close}>
  {#if loading}
    <p class="flex items-center gap-2 text-muted"><Spinner />{$t("scanning.rearrange.loading")}</p>
  {:else if arr}
    <Alert severity="info" class="mb-3">
      {picked === null ? $t("scanning.rearrange.hint") : $t("scanning.rearrange.picked", { page: picked + 1 })}
    </Alert>
    <h3 class="m-0 mb-2 text-base font-semibold">{$t("scanning.rearrange.slots")}</h3>
    <ul class="m-0 grid list-none grid-cols-2 gap-3 p-0 @md:grid-cols-4 @xl:grid-cols-6">
      {#each arr.slots as entry, slot (slot)}
        <li class="flex min-w-0 flex-col gap-1">
          <span class="text-sm font-semibold">{$t("scanning.rearrange.slot", { page: slot + 1 })}</span>
          {#if entry.kind === "scan" && (picked === null || picked === entry.source)}
            <ScanPageTile url={thumbs[entry.source]} label={$t("scanning.rearrange.scanPage", { page: entry.source + 1 })} picked={picked === entry.source} disabled={busy} onPick={() => pick(entry.source)} />
          {:else}
            <button
              type="button"
              class="flex aspect-[210/297] min-h-11 w-full items-center justify-center rounded-md border-2 border-dashed p-1 text-xs {picked === null ? 'border-line text-muted' : 'border-primary text-content hover:bg-surface-sunken'}"
              disabled={busy || picked === null}
              aria-label={$t("scanning.rearrange.slot", { page: slot + 1 })}
              onclick={() => place(slot)}
            >
              {#if entry.kind === "scan"}
                <img src={thumbs[entry.source]} alt={$t("scanning.rearrange.scanPage", { page: entry.source + 1 })} class="w-full rounded-sm border border-line bg-white opacity-70" />
              {:else}
                {$t("scanning.rearrange.missingTile")}
              {/if}
            </button>
          {/if}
        </li>
      {/each}
    </ul>
    <h3 class="m-0 mt-4 mb-2 text-base font-semibold">{$t("scanning.rearrange.loose")}</h3>
    {#if arr.tail.length}
      <ul class="m-0 grid list-none grid-cols-2 gap-3 p-0 @md:grid-cols-4 @xl:grid-cols-6">
        {#each arr.tail as source (source)}
          <li class="min-w-0"><ScanPageTile url={thumbs[source]} label={$t("scanning.rearrange.scanPage", { page: source + 1 })} picked={picked === source} disabled={busy} onPick={() => pick(source)} /></li>
        {/each}
      </ul>
    {:else}
      <p class="m-0 text-sm text-muted">{$t("scanning.rearrange.looseEmpty")}</p>
    {/if}
  {/if}
  {#snippet footer()}
    <Button variant="outlined" severity="secondary" disabled={busy || unchanged} onClick={() => { arr = initial; picked = null; }}>{$t("scanning.rearrange.reset")}</Button>
    <Button loading={busy} disabled={busy || loading || unchanged} onClick={apply}>{$t("scanning.rearrange.apply")}</Button>
  {/snippet}
</Modal>
