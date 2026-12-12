<script lang="ts">
  // A student's shared result (issue #207, docs/dev/result_sharing.md): public, no session. The link fragment never reaches the server; the PDFs are decrypted only here and shown view-only (no download button; a determined student can still capture the screen).
  import { onDestroy, onMount, untrack } from "svelte";
  import { faLock, faRotateRight } from "@fortawesome/free-solid-svg-icons";
  import { openResultShare, type SealedReview } from "#lib/api/resultShares";
  import { t, translate } from "#lib/i18n";
  import { Alert, Button, Field, PageShell, Spinner, TextInput } from "#lib/components/ui";
  import AuthCard from "#lib/components/unlock/AuthCard.svelte";
  import ReviewForm from "#lib/components/sharing/ReviewForm.svelte";
  import ResultClassInfo from "#lib/components/sharing/ResultClassInfo.svelte";
  import DualPdfPreview from "#lib/components/DualPdfPreview.svelte";
  import PdfEmbedViewer from "#lib/components/PdfEmbedViewer.svelte";
  import {
    lookupSecret,
    openSealedShare,
    parseShareLink,
    type ReviewItem,
    type SealedShare,
    type ShareClassStats,
    type ShareFactor,
    type ShareLink,
  } from "#lib/sharing/shareCrypto";
  import { failureKind, failureMessage, reportStudentPageError, withRetry } from "#lib/sharing/studentPage";
  import { formatDate } from "#lib/utils/format";
  import type { GradingKeyRow } from "#lib/analytics/gradingKey";

  type Phase = "loading" | "code" | "ready" | "error";
  /** "wrong": the code does not fit (GCM refuses it); "broken": this browser could not run the decryption. */
  type Opened = "ok" | "wrong" | "broken";

  /** A viewer that has shown nothing by then is stuck (WASM blocked, memory): say so instead of a blank box. */
  const VIEWER_STALL_MS = 45_000;

  let phase = $state<Phase>("loading");
  let message = $state("");
  let canRetry = $state(false);
  let retryNotice = $state("");
  let viewerStalled = $state(false);
  let viewerTimer: ReturnType<typeof setTimeout> | undefined;
  let code = $state("");
  let codeError = $state("");
  let unlocking = $state(false);
  let factor = $state<ShareFactor>("none");
  let expiresAt = $state("");
  let examTitle = $state("");
  let gradedUrl = $state("");
  let solutionUrl = $state("");
  let sheet = $state(false);
  let contentUpdatedAt = $state<string | null>(null);
  let reviewUntil = $state<string | null>(null);
  let reviewItems = $state.raw<ReviewItem[]>([]);
  let gradingKey = $state.raw<GradingKeyRow[] | undefined>(undefined);
  let classStats = $state.raw<ShareClassStats | undefined>(undefined);
  let contentKey = $state.raw<Uint8Array | null>(null);
  let lookup = $state.raw<Uint8Array | null>(null);
  let review = $state.raw<SealedReview | null>(null);
  let link = $state.raw<ShareLink | null>(null);
  let sealed: SealedShare | null = null;

  const pdfUrl = (bytes: Uint8Array) => URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));

  async function decryptWith(input: string | null): Promise<Opened> {
    if (!link || !sealed) return "broken";
    try {
      const opened = await openSealedShare(link, factor, input, sealed);
      const { header, documents } = opened;
      contentKey = opened.contentKey;
      reviewItems = header.items ?? [];
      gradingKey = header.gradingKey;
      classStats = header.classStats;
      examTitle = header.examTitle;
      sheet = header.kind === "sheet";
      gradedUrl = pdfUrl(documents.graded);
      if (documents.solution) solutionUrl = pdfUrl(documents.solution);
      phase = "ready";
      return "ok";
    } catch (err) {
      if (err instanceof DOMException && err.name === "OperationError") return "wrong";
      reportStudentPageError("result", "decrypt", err);
      return "broken";
    }
  }

  function fail(text: string, retry: boolean) {
    phase = "error";
    message = text;
    canRetry = retry;
    retryNotice = "";
  }

  async function load() {
    phase = "loading";
    canRetry = false;
    retryNotice = "";
    const current = parseShareLink(window.location.href);
    link = current;
    if (!current) return fail(translate("sharing.portal.invalid"), false);
    try {
      const secret = await lookupSecret(current);
      lookup = secret;
      const res = await withRetry(() => openResultShare(current.shareId, secret), (notice) => (retryNotice = notice));
      contentUpdatedAt = res.contentUpdatedAt;
      reviewUntil = res.reviewUntil;
      review = res.review;
      factor = res.factor;
      expiresAt = res.expiresAt;
      sealed = res.sealed;
    } catch (err) {
      const kind = failureKind(err);
      if (kind === "gone") return fail(translate("sharing.portal.notFound"), false);
      reportStudentPageError("result", "open", err);
      return fail(failureMessage(kind, translate("sharing.portal.failed")), true);
    }
    retryNotice = "";
    if (factor !== "none") {
      phase = "code";
      return;
    }
    const opened = await decryptWith(null);
    if (opened !== "ok") fail(translate(opened === "broken" ? "sharing.studentPage.browserFailed" : "sharing.portal.failed"), false);
  }

  onMount(() => void load());

  onDestroy(() => {
    clearTimeout(viewerTimer);
    if (gradedUrl) URL.revokeObjectURL(gradedUrl);
    if (solutionUrl) URL.revokeObjectURL(solutionUrl);
  });

  async function unlock() {
    if (!code.trim()) return;
    unlocking = true;
    codeError = "";
    const opened = await decryptWith(code);
    if (opened !== "ok") codeError = translate(opened === "wrong" ? "sharing.portal.wrongCode" : "sharing.studentPage.browserFailed");
    unlocking = false;
  }

  function viewerShown() {
    clearTimeout(viewerTimer);
    viewerStalled = false;
  }

  // The viewer must show the PDF within VIEWER_STALL_MS of decrypting it.
  $effect.pre(() => {
    const ready = phase === "ready";
    untrack(() => {
      clearTimeout(viewerTimer);
      if (!ready) return;
      viewerTimer = setTimeout(() => {
        viewerStalled = true;
        reportStudentPageError("result", "viewer", new Error(`viewer showed nothing within ${VIEWER_STALL_MS / 1000} s`));
      }, VIEWER_STALL_MS);
    });
  });
</script>

<svelte:head>
  <title>{sheet ? $t("sharing.portal.sheetTitle") : $t("sharing.portal.title")}</title>
  <meta name="robots" content="noindex, nofollow" />
  <meta name="referrer" content="no-referrer" />
</svelte:head>

{#if phase === "ready"}
  <PageShell width="full" class="flex flex-col gap-3">
    <header class="flex min-w-0 flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h1 class="m-0 min-w-0 truncate text-xl font-semibold">{examTitle || (sheet ? $t("sharing.portal.sheetTitle") : $t("sharing.portal.title"))}</h1>
      {#if expiresAt}
        <span class="text-sm text-muted">{$t("sharing.portal.expires", { date: formatDate(expiresAt) })}</span>
      {/if}
      {#if contentUpdatedAt}
        <span class="w-full text-sm text-muted">{$t("review.form.updatedOn", { date: formatDate(contentUpdatedAt) })}</span>
      {/if}
    </header>
    {#if viewerStalled}
      <Alert severity="warning">
        {$t("sharing.studentPage.viewerFailed")}
        {#snippet actions()}
          <Button variant="outlined" severity="warning" size="sm" icon={faRotateRight} onClick={() => window.location.reload()}>{$t("sharing.studentPage.reload")}</Button>
        {/snippet}
      </Alert>
    {/if}
    {#if solutionUrl}
      <!-- A flex column with a fixed height: DualPdfPreview's flex-1 fills it, while a content-sized parent shrinks it to its minimum (issue #210). -->
      <div class="flex h-[75dvh] min-h-0 min-w-0 flex-col">
        <DualPdfPreview
          previewPdfUrl={gradedUrl}
          previewSolutionPdfUrl={solutionUrl}
          showLoesungPreview={true}
          titleAngabe={$t("sharing.portal.gradedTitle")}
          titleLoesung={$t("sharing.portal.solutionTitle")}
          downloadable={false}
          onShown={viewerShown}
        />
      </div>
    {:else}
      <div class="h-[75dvh] min-h-0 min-w-0 overflow-hidden rounded-md border border-line bg-surface-viewer">
        <PdfEmbedViewer src={gradedUrl} onShown={viewerShown} />
      </div>
    {/if}
    <ResultClassInfo {gradingKey} {classStats} />
    {#if reviewUntil && reviewItems.length > 0 && link && lookup && contentKey}
      <ReviewForm shareId={link.shareId} {lookup} {contentKey} items={reviewItems} {reviewUntil} {review} />
    {/if}
    <p class="m-0 text-xs text-subtle">{$t("sharing.portal.privacy")}</p>
  </PageShell>
{:else}
  <AuthCard title={$t("sharing.portal.title")}>
    {#if phase === "loading"}
      <div class="flex items-center gap-2 text-sm text-muted"><Spinner />{$t("sharing.portal.loading")}</div>
      {#if retryNotice}<p class="m-0 mt-2 text-sm text-muted" role="status">{retryNotice}</p>{/if}
    {:else if phase === "error"}
      <Alert severity="danger">{message}</Alert>
      {#if canRetry}
        <Button class="mt-4" block icon={faRotateRight} onClick={() => void load()}>{$t("sharing.studentPage.tryAgain")}</Button>
      {/if}
    {:else}
      <form onsubmit={(e) => { e.preventDefault(); unlock(); }} class="flex flex-col gap-5">
        <p class="m-0 text-sm text-content">
          {factor === "sticker" ? $t("sharing.portal.stickerPrompt") : $t("sharing.portal.codePrompt")}
        </p>
        <Field forId="share-code" label={$t("sharing.portal.codeLabel")} error={codeError || undefined}>
          {#snippet children({ id })}
            <TextInput
              {id}
              bind:value={code}
              placeholder="ABCD-EFGH"
              autocomplete="off"
              autocapitalize="characters"
              spellcheck={false}
              invalid={!!codeError}
              disabled={unlocking}
              class="font-mono tracking-widest"
            />
          {/snippet}
        </Field>
        <Button type="submit" block icon={faLock} loading={unlocking} disabled={unlocking || !code.trim()}>
          {$t("sharing.portal.unlock")}
        </Button>
      </form>
    {/if}
    {#if expiresAt && phase !== "error"}
      <p class="m-0 mt-5 text-sm text-muted">{$t("sharing.portal.expires", { date: formatDate(expiresAt) })}</p>
    {/if}
    <p class="m-0 mt-2 text-xs text-subtle">{$t("sharing.portal.privacy")}</p>
  </AuthCard>
{/if}
