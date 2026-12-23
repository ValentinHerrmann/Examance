<script lang="ts">
  /** Team sign-up link of a sheet use (issue #434, docs/dev/team_signup.md): open it with size limits, topic, question, codes and deadline; show its QR code; print one-time codes; close it. */
  import QRCode from "qrcode";
  import { faCopy, faLink, faPrint } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { apiErrorMessage } from "#lib/api/client";
  import { Alert, Button, Checkbox, ConfirmDialog, Field, Modal, Spinner, TextInput } from "#lib/components/ui";
  import { closeSignup, newSignupCodes, openSignupLink, updateSignupLink, type SignupLinkState, type SignupSettings, type SignupUse } from "#lib/gradebook/teamSignupSync";
  import { SIGNUP_MAX_TEAM, SIGNUP_QUESTION_MAX } from "#lib/gradebook/teamSignup";
  import { renderShareSlips } from "#lib/sharing/slipsPdf";
  import { downloadBlob } from "#lib/utils/download";
  import { formatDate } from "#lib/utils/format";
  import { today } from "#lib/courses/enrolment";
  import { createCopyState } from "#lib/utils/copyState.svelte";

  interface Props {
    open: boolean;
    use: () => SignupUse;
    /** The live link, or null; loading while undefined. */
    linkState: SignupLinkState | null | undefined;
    /** False while sign-up is off or blocked: an existing link can only be read and closed. */
    canChange?: boolean;
    /** Reading the link failed: nothing may be opened, or a live link would be replaced. */
    loadError?: string;
    onState: (state: SignupLinkState | null) => void;
    onClose: () => void;
  }

  let { open, use, linkState, canChange = true, loadError = "", onState, onClose }: Props = $props();

  const DAY = 86_400_000;
  /** Local calendar days throughout: the link ends at the chosen day's local end. */
  const inDays = (days: number) => today(new Date(Date.now() + days * DAY));
  const endOf = (day: string) => new Date(`${day}T23:59:00`);

  let minSize = $state("2");
  let maxSize = $state("4");
  let askTopic = $state(false);
  let question = $state("");
  let codesRequired = $state(false);
  let deadline = $state(inDays(14));
  let codeCount = $state("10");
  let busy = $state(false);
  let error = $state("");
  let confirmClose = $state(false);
  let qr = $state("");
  const clipboard = createCopyState();

  function fill(s: SignupSettings) {
    minSize = String(s.minSize);
    maxSize = String(s.maxSize);
    askTopic = s.askTopic;
    question = s.question ?? "";
    codesRequired = s.codesRequired;
    deadline = today(new Date(s.expiresAt));
  }

  const toInt = (v: string) => Math.trunc(Number(v));
  let sizeError = $derived.by(() => {
    const lo = toInt(minSize);
    const hi = toInt(maxSize);
    if (!(lo >= 1 && hi >= 1 && lo <= SIGNUP_MAX_TEAM && hi <= SIGNUP_MAX_TEAM)) return translate("gradebook.signup.sizeRange", { max: SIGNUP_MAX_TEAM });
    return lo > hi ? translate("gradebook.signup.sizeOrder") : "";
  });
  // Today is still valid (a live link ending today stays editable); the upper bound mirrors the server's 90 days from now.
  let deadlineError = $derived(deadline >= today() && endOf(deadline).getTime() <= Date.now() + 90 * DAY ? "" : translate("gradebook.signup.deadlineRange"));

  /** End of the chosen day in local time. */
  function settings(): SignupSettings {
    const end = endOf(deadline);
    return { minSize: toInt(minSize), maxSize: toInt(maxSize), askTopic, question: question.trim() || undefined, codesRequired, expiresAt: end.toISOString() };
  }

  async function run(job: () => Promise<void>) {
    busy = true;
    error = "";
    try {
      await job();
    } catch (err) {
      error = apiErrorMessage(err, translate("gradebook.signup.failed"));
    } finally {
      busy = false;
    }
  }

  const start = () => run(async () => onState(await openSignupLink(use(), settings())));
  const save = () => run(async () => onState(await updateSignupLink(use(), settings())));
  const close = () =>
    run(async () => {
      await closeSignup(use());
      confirmClose = false;
      onState(null);
    });

  const printCodes = () =>
    run(async () => {
      const count = Math.min(200, Math.max(1, toInt(codeCount) || 1));
      const { codes, codesLeft, url } = await newSignupCodes(use(), count);
      const u = use();
      const expiresAt = new Date(linkState?.expiresAt ?? Date.now());
      if (linkState) onState({ ...linkState, codesLeft });
      try {
        const pdf = await renderShareSlips({
          examTitle: u.title,
          factor: "code",
          entries: codes.map((code, i) => ({ name: translate("gradebook.signup.slipName", { n: i + 1 }), url, code, expiresAt })),
          texts: { pdfTitle: translate("gradebook.signup.slipPdf", { title: u.title }), scan: translate("gradebook.signup.slipScan"), hint: translate("gradebook.signup.slipHint"), codeTitle: translate("gradebook.signup.slipCode") },
        });
        downloadBlob(new Blob([pdf as BlobPart], { type: "application/pdf" }), `${translate("gradebook.signup.slipFile")}.pdf`);
      } catch (err) {
        // The codes are registered already and never shown again: hand them over rather than lose them.
        console.warn("Code slips failed", err);
        error = translate("gradebook.signup.slipsFailed", { codes: codes.join(", ") });
      }
    });

  let filledFor = "";
  $effect.pre(() => {
    const url = linkState?.url ?? "";
    const live = linkState;
    if (url === filledFor) return;
    filledFor = url;
    if (live) fill(live.settings);
    qr = "";
    if (url) void QRCode.toDataURL(url, { errorCorrectionLevel: "M", margin: 1, width: 320 }).then((data) => (qr = data));
  });
</script>

<Modal {open} size="medium" title={$t("gradebook.signup.title")} {onClose} {error}>
  {#if linkState === undefined && loadError}
    <Alert severity="danger">{loadError}</Alert>
  {:else if linkState === undefined}
    <div class="flex justify-center p-6"><Spinner /></div>
  {:else if !canChange}
    <Alert severity="info">{$t(linkState ? "gradebook.signup.offLive" : "gradebook.signup.off")}</Alert>
    {#if linkState}<p class="mt-3 mb-0 text-sm">{$t("gradebook.signup.validUntil", { date: formatDate(linkState.expiresAt) })}</p>{/if}
  {:else}
    <div class="flex flex-col gap-4">
      {#if linkState}
        <div class="grid min-w-0 gap-4 sm:grid-cols-[auto_minmax(0,1fr)]">
          {#if qr}<img src={qr} alt={$t("gradebook.signup.qrAlt")} class="size-48 justify-self-center rounded-md border border-line bg-white sm:size-56" />{/if}
          <div class="flex min-w-0 flex-col gap-2">
            <p class="m-0 font-mono text-xs break-all">{linkState.url}</p>
            <div><Button size="sm" variant="outlined" icon={faCopy} onClick={() => clipboard.copy(linkState.url)}>{clipboard.copied ? $t("gradebook.signup.copied") : $t("gradebook.signup.copy")}</Button></div>
            <p class="m-0 text-sm">{$t("gradebook.signup.free", { count: linkState.free })}</p>
            <p class="m-0 text-sm">{$t("gradebook.signup.validUntil", { date: formatDate(linkState.expiresAt) })}</p>
            {#if linkState.settings.codesRequired}<p class="m-0 text-sm">{$t("gradebook.signup.codesLeft", { count: linkState.codesLeft })}</p>{/if}
          </div>
        </div>
        <Alert severity="info">{$t("gradebook.signup.liveHint")}</Alert>
      {:else}
        <p class="m-0">{$t("gradebook.signup.intro")}</p>
        <Alert severity="warning">{$t("gradebook.signup.privacy")}</Alert>
      {/if}

      <div class="grid gap-3 sm:grid-cols-3">
        <Field label={$t("gradebook.signup.minSize")}>{#snippet children({ id })}<TextInput {id} type="number" bind:value={minSize} invalid={!!sizeError} />{/snippet}</Field>
        <Field label={$t("gradebook.signup.maxSize")}>{#snippet children({ id })}<TextInput {id} type="number" bind:value={maxSize} invalid={!!sizeError} />{/snippet}</Field>
        <Field label={$t("gradebook.signup.deadline")} error={deadlineError || undefined}>{#snippet children({ id })}<TextInput {id} type="date" bind:value={deadline} invalid={!!deadlineError} />{/snippet}</Field>
      </div>
      {#if sizeError}<p class="m-0 text-sm text-danger-fg">{sizeError}</p>{/if}
      <Checkbox bind:checked={askTopic} label={$t("gradebook.signup.askTopic")} />
      <Field label={$t("gradebook.signup.question")} hint={$t("gradebook.signup.questionHint")}>
        {#snippet children({ id })}<TextInput {id} bind:value={question} maxlength={SIGNUP_QUESTION_MAX} />{/snippet}
      </Field>
      <Checkbox bind:checked={codesRequired} label={$t("gradebook.signup.codesRequired")} />

      {#if linkState?.settings.codesRequired}
        <div class="flex flex-wrap items-end gap-2">
          <Field label={$t("gradebook.signup.codeCount")}>{#snippet children({ id })}<TextInput {id} type="number" class="w-28" bind:value={codeCount} />{/snippet}</Field>
          <Button variant="outlined" icon={faPrint} disabled={busy} onClick={printCodes}>{$t("gradebook.signup.printCodes")}</Button>
        </div>
      {/if}
    </div>
  {/if}
  {#snippet footer()}
    {#if linkState}
      <Button variant="outlined" severity="danger" disabled={busy} onClick={() => (confirmClose = true)}>{$t("gradebook.signup.close")}</Button>
      {#if canChange}<Button disabled={busy || !!sizeError || !!deadlineError} onClick={save}>{$t("gradebook.signup.save")}</Button>{/if}
    {:else if linkState === null && canChange}
      <Button icon={faLink} disabled={busy || !!sizeError || !!deadlineError} onClick={start}>{$t("gradebook.signup.open")}</Button>
    {/if}
  {/snippet}
</Modal>

<ConfirmDialog
  open={confirmClose}
  title={$t("gradebook.signup.closeTitle")}
  message={$t("gradebook.signup.closeMessage")}
  confirmText={$t("gradebook.signup.close")}
  cancelText={$t("common.cancel")}
  severity="danger"
  role="alertdialog"
  {busy}
  onConfirm={close}
  onCancel={() => (confirmClose = false)}
/>
