<script lang="ts">
  /** Shows a stored scan's tilted pages as scanned beside the straightened preview; only the pages the teacher keeps ticked are turned (docs/dev/omr.md "Tilted pages"). Opened through `open`. */
  import { get } from "svelte/store";
  import { t, translate } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { Alert, Button, Checkbox, Modal, Spinner } from "#lib/components/ui";
  import { sessionStore } from "#lib/stores/session";
  import { renderPdfPages } from "#lib/pdf/renderPages";
  import { loadScanTilts, SplitRefused, straightenScanPages, type TiltedPage } from "#lib/scan/scanActions";
  import { TILT_NOTICE_DEG } from "#lib/scan/straighten";

  interface Props {
    examId: string;
    /** After a successful apply, with the message to show and the submission it changed. */
    onDone: (message: string, id: string) => void;
  }

  let { examId, onDone }: Props = $props();

  let target = $state.raw<{ id: string; label: string } | null>(null);
  let loading = $state(false);
  let busy = $state(false);
  let error = $state("");
  let pages = $state.raw<TiltedPage[]>([]);
  let thumbs = $state.raw<string[]>([]);
  let chosen = $state.raw<ReadonlySet<number>>(new Set());
  let version = "";
  let loadSeq = 0;

  const messageOf = (err: unknown) => (err instanceof SplitRefused ? translate(err.key, err.params) : translate("scanning.straighten.error", { message: err instanceof Error ? err.message : String(err) }));
  const keys = () => {
    const session = get(sessionStore);
    return { key: session.sessionKey, fallbackKey: session.fallbackSessionKey };
  };

  /** Opens the dialog for submission *id*; *label* names the student in the title. Pages tilted by `TILT_NOTICE_DEG` or more start ticked. */
  export async function open(id: string, label: string): Promise<void> {
    const seq = ++loadSeq;
    target = { id, label };
    error = "";
    pages = [];
    thumbs = [];
    chosen = new Set();
    loading = true;
    try {
      const scan = await loadScanTilts(examId, id, keys());
      const rendered = scan.pages.length ? await renderPdfPages(scan.bytes) : [];
      if (seq !== loadSeq) return;
      pages = scan.pages;
      version = scan.version;
      thumbs = rendered.map((p) => p.url);
      chosen = new Set(scan.pages.filter((p) => Math.abs(p.deg) >= TILT_NOTICE_DEG).map((p) => p.index));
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

  function toggle(index: number, on: boolean) {
    const next = new Set(chosen);
    if (on) next.add(index);
    else next.delete(index);
    chosen = next;
  }

  async function apply() {
    if (!target) return;
    busy = true;
    error = "";
    try {
      const picked = pages.filter((p) => chosen.has(p.index));
      const id = target.id;
      const result = await straightenScanPages(examId, id, picked, version, keys());
      close();
      onDone(translate(result.reread ? "scanning.straighten.done" : "scanning.straighten.doneNoReread", { count: picked.length }), id);
    } catch (err) {
      error = messageOf(err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal open={target !== null} size="large" tall title={target ? $t("scanning.straighten.title", { label: target.label }) : ""} {error} onClose={close}>
  {#if loading}
    <p class="flex items-center gap-2 text-muted"><Spinner />{$t("scanning.straighten.loading")}</p>
  {:else if !pages.length && !error}
    <p class="m-0 text-muted">{$t("scanning.straighten.none")}</p>
  {:else if pages.length}
    <Alert severity="info" class="mb-3">{$t("scanning.straighten.hint")}</Alert>
    <ul class="m-0 flex list-none flex-col gap-4 p-0">
      {#each pages as page (page.index)}
        <li class="flex min-w-0 flex-col gap-2 rounded-md border border-line p-2">
          <Checkbox
            checked={chosen.has(page.index)}
            disabled={busy}
            onChange={(on) => toggle(page.index, on)}
            label={$t("scanning.straighten.page", { page: page.index + 1, deg: $fmt.number(Math.abs(page.deg), { maximumFractionDigits: 1 }) })}
          />
          <div class="grid grid-cols-2 gap-3">
            <figure class="m-0 flex min-w-0 flex-col gap-1">
              <img src={thumbs[page.index]} alt="" class="w-full rounded-sm border border-line bg-white" />
              <figcaption class="text-xs text-muted">{$t("scanning.straighten.asScanned")}</figcaption>
            </figure>
            <figure class="m-0 flex min-w-0 flex-col gap-1">
              <div class="overflow-hidden rounded-sm border border-line bg-white">
                <img src={thumbs[page.index]} alt="" class="block w-full" style="transform: rotate({-page.deg}deg)" />
              </div>
              <figcaption class="text-xs text-muted">{$t("scanning.straighten.preview")}</figcaption>
            </figure>
          </div>
        </li>
      {/each}
    </ul>
  {/if}
  {#snippet footer()}
    <Button loading={busy} disabled={busy || loading || chosen.size === 0} onClick={apply}>{$t("scanning.straighten.apply", { count: chosen.size })}</Button>
  {/snippet}
</Modal>
