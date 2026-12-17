<script lang="ts">
  /** Shows the tilted pages of one scan or many, each as scanned beside the straightened preview; only the pages the teacher keeps ticked are turned, every shown scan counts as reviewed (docs/dev/omr.md "Tilted pages"). Opened through `open`; `restore` undoes a straighten. */
  import { get } from "svelte/store";
  import { t, translate } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { Alert, Button, Checkbox, Modal, Spinner } from "#lib/components/ui";
  import { sessionStore } from "#lib/stores/session";
  import { askConfirm, tellUser } from "#lib/stores/appDialogs";
  import { renderPdfPages } from "#lib/pdf/renderPages";
  import { loadScanTilts, markTiltReviewed, restoreScanPages, SplitRefused, straightenScanPages, type TiltedPage } from "#lib/scan/scanActions";
  import { TILT_NOTICE_DEG } from "#lib/scan/straighten";

  interface Target {
    id: string;
    label: string;
  }

  interface Scan extends Target {
    pages: TiltedPage[];
    thumbs: string[];
    version: string;
  }

  interface Props {
    examId: string;
    /** After a successful apply, with the message to show and the submissions it changed. */
    onDone: (message: string, ids: string[]) => void;
    /** Closed without applying: measuring may still have stored counts of scans not measured before. */
    onDismiss?: () => void;
  }

  let { examId, onDone, onDismiss }: Props = $props();

  let targets = $state.raw<Target[]>([]);
  let isOpen = $state(false);
  let progress = $state.raw<{ key: "scanning.straighten.measuring" | "scanning.straighten.applying"; current: number; total: number } | null>(null);
  let busy = $state(false);
  let error = $state("");
  let scans = $state.raw<Scan[]>([]);
  let skipped = $state.raw<string[]>([]);
  let failed = $state.raw<string[]>([]);
  /** Ticked pages as `id:index`. */
  let chosen = $state.raw<ReadonlySet<string>>(new Set());
  let loadSeq = 0;

  const single = $derived(targets.length === 1);
  // One scan keeps its plain "measuring" line; several count up.
  const progressText = $derived.by(() => {
    if (!progress) return "";
    if (single && progress.key === "scanning.straighten.measuring") return $t("scanning.straighten.loading");
    return $t(progress.key, { current: progress.current, total: progress.total });
  });
  const pick = (id: string, index: number) => `${id}:${index}`;
  const messageOf = (err: unknown) => (err instanceof SplitRefused ? translate(err.key, err.params) : translate("scanning.straighten.error", { message: err instanceof Error ? err.message : String(err) }));
  const keys = () => {
    const session = get(sessionStore);
    return { key: session.sessionKey, fallbackKey: session.fallbackSessionKey };
  };

  const isGradedRefusal = (err: unknown) => err instanceof SplitRefused && err.key === "scanning.straighten.graded";

  /** One scan with its tilted pages and their thumbnails, or null when none is tilted. */
  async function measure(target: Target): Promise<Scan | null> {
    const scan = await loadScanTilts(examId, target.id, keys());
    if (!scan.pages.length) return null;
    // Only the tilted pages: a class set of full thumbnails would not fit an iPad tab.
    const rendered = await renderPdfPages(scan.bytes, undefined, new Set(scan.pages.map((p) => p.index)));
    return { ...target, pages: scan.pages, thumbs: rendered.map((p) => p.url), version: scan.version };
  }

  /** Measures every scan of *list*, one at a time; null once a newer `open` took over. */
  async function measureAll(list: Target[], seq: number): Promise<{ found: Scan[]; graded: string[]; broken: string[] } | null> {
    const found: Scan[] = [];
    const graded: string[] = [];
    const broken: string[] = [];
    for (const [i, target] of list.entries()) {
      progress = { key: "scanning.straighten.measuring", current: i + 1, total: list.length };
      let scan: Scan | null = null;
      let failure: unknown = null;
      try {
        scan = await measure(target); // NOSONAR: one scan at a time keeps memory bounded
      } catch (err) {
        failure = err;
      }
      if (seq !== loadSeq) return null;
      if (scan) found.push(scan);
      // One scan: its refusal is the dialog's error; several: graded ones are skipped, others failed.
      if (failure && list.length === 1) error = messageOf(failure);
      else if (failure) (isGradedRefusal(failure) ? graded : broken).push(target.label);
    }
    return { found, graded, broken };
  }

  /** Measures each scan of *list* in turn and shows those with tilted pages; for one scan a refusal is the dialog's error, for several the graded ones are listed as skipped. Pages tilted by `TILT_NOTICE_DEG` or more start ticked. */
  export async function open(list: Target[]): Promise<void> {
    const seq = ++loadSeq;
    targets = list;
    isOpen = true;
    error = "";
    scans = [];
    skipped = [];
    failed = [];
    chosen = new Set();
    const result = await measureAll(list, seq);
    if (!result) return;
    scans = result.found;
    skipped = result.graded;
    failed = result.broken;
    chosen = new Set(result.found.flatMap((s) => s.pages.filter((p) => Math.abs(p.deg) >= TILT_NOTICE_DEG).map((p) => pick(s.id, p.index))));
    progress = null;
  }

  /** Puts a scan's straightened pages back as scanned (the undo of a straighten), after a confirm; no dialog opens. */
  export async function restore(target: Target): Promise<void> {
    if (!(await askConfirm(translate("scanning.straighten.restoreConfirm", { label: target.label })))) return;
    try {
      const result = await restoreScanPages(examId, target.id, keys());
      if (!result.restored) {
        void tellUser(translate("scanning.straighten.restoreNone"));
        return;
      }
      onDone(translate(result.reread ? "scanning.straighten.restored" : "scanning.straighten.restoredNoReread", { count: result.restored }), [target.id]);
    } catch (err) {
      void tellUser(err instanceof SplitRefused ? translate(err.key, err.params) : translate("scanning.straighten.restoreError", { message: err instanceof Error ? err.message : String(err) }), { severity: "error" });
    }
  }

  function close() {
    loadSeq++;
    isOpen = false;
    progress = null;
  }

  function dismiss() {
    close();
    onDismiss?.();
  }

  function toggle(key: string, on: boolean) {
    const next = new Set(chosen);
    if (on) next.add(key);
    else next.delete(key);
    chosen = next;
  }

  /** Straightens one scan's ticked pages, or only marks it reviewed when none is ticked; the number of pages turned and whether the MC answers were read again. */
  async function applyTo(scan: Scan): Promise<{ pages: number; reread: boolean }> {
    const picked = scan.pages.filter((p) => chosen.has(pick(scan.id, p.index)));
    if (!picked.length) {
      await markTiltReviewed(examId, scan.id, keys());
      return { pages: 0, reread: true };
    }
    const result = await straightenScanPages(examId, scan.id, picked, scan.version, keys());
    return { pages: picked.length, reread: result.reread };
  }

  async function apply() {
    busy = true;
    error = "";
    const done: string[] = [];
    const broken: string[] = [];
    let pages = 0;
    let reread = true;
    try {
      for (const [i, scan] of scans.entries()) {
        progress = { key: "scanning.straighten.applying", current: i + 1, total: scans.length };
        try {
          const result = await applyTo(scan); // NOSONAR: one scan at a time, each re-reads its MC answers
          pages += result.pages;
          reread &&= result.reread;
          done.push(scan.id);
        } catch (err) {
          if (single) throw err;
          broken.push(scan.label);
        }
      }
      close();
      const singleKey = reread ? "scanning.straighten.done" : "scanning.straighten.doneNoReread";
      const allKey = reread ? "scanning.straighten.doneAll" : "scanning.straighten.doneAllNoReread";
      const message = single ? translate(singleKey, { count: pages }) : translate(allKey, { pages, scans: done.length });
      onDone(broken.length ? `${message}\n${translate("scanning.straighten.failed", { students: broken.join(", ") })}` : message, done);
    } catch (err) {
      error = messageOf(err);
    } finally {
      busy = false;
      progress = null;
    }
  }
</script>

<Modal
  open={isOpen}
  size="large"
  tall
  title={single ? $t("scanning.straighten.title", { label: targets[0].label }) : $t("scanning.straighten.titleAll")}
  {error}
  onClose={dismiss}
>
  {#if progress}
    <p class="flex items-center gap-2 text-muted">
      <Spinner />{progressText}
    </p>
  {/if}
  {#if !progress || busy}
    {#if skipped.length}
      <Alert severity="info" class="mb-3">{$t("scanning.straighten.skippedGraded", { students: skipped.join(", ") })}</Alert>
    {/if}
    {#if failed.length}
      <Alert severity="warning" class="mb-3">{$t("scanning.straighten.failed", { students: failed.join(", ") })}</Alert>
    {/if}
    {#if !scans.length && !error}
      <p class="m-0 text-muted">{$t("scanning.straighten.none")}</p>
    {:else if scans.length}
      <Alert severity="info" class="mb-3">{$t("scanning.straighten.hint")}</Alert>
      <div class="flex flex-col gap-5">
        {#each scans as scan (scan.id)}
          <section class="flex min-w-0 flex-col gap-3">
            {#if !single}
              <h3 class="m-0 text-base font-semibold text-content">{scan.label}</h3>
            {/if}
            <ul class="m-0 flex list-none flex-col gap-4 p-0">
              {#each scan.pages as page (page.index)}
                {@const key = pick(scan.id, page.index)}
                <li class="flex min-w-0 flex-col gap-2 rounded-md border border-line p-2">
                  <Checkbox
                    checked={chosen.has(key)}
                    disabled={busy}
                    onChange={(on) => toggle(key, on)}
                    label={$t("scanning.straighten.page", { page: page.index + 1, deg: $fmt.number(Math.abs(page.deg), { maximumFractionDigits: 1 }) })}
                  />
                  <div class="grid grid-cols-2 gap-3">
                    <figure class="m-0 flex min-w-0 flex-col gap-1">
                      <img src={scan.thumbs[page.index]} alt="" class="w-full rounded-sm border border-line bg-white" />
                      <figcaption class="text-xs text-muted">{$t("scanning.straighten.asScanned")}</figcaption>
                    </figure>
                    <figure class="m-0 flex min-w-0 flex-col gap-1">
                      <div class="overflow-hidden rounded-sm border border-line bg-white">
                        <img src={scan.thumbs[page.index]} alt="" class="block w-full" style="transform: rotate({-page.deg}deg)" />
                      </div>
                      <figcaption class="text-xs text-muted">{$t("scanning.straighten.preview")}</figcaption>
                    </figure>
                  </div>
                </li>
              {/each}
            </ul>
          </section>
        {/each}
      </div>
    {/if}
  {/if}
  {#snippet footer()}
    <!-- With several scans, apply also marks a scan with nothing ticked as reviewed, so it may run with no page chosen. -->
    <Button loading={busy} disabled={busy || progress !== null || !scans.length || (single && chosen.size === 0)} onClick={apply}>{$t("scanning.straighten.apply", { count: chosen.size })}</Button>
  {/snippet}
</Modal>
