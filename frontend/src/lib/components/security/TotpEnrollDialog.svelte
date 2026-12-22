<script lang="ts">
  /** Sets up the authenticator factor, reached from the enrollment scope without a full session. The QR is rendered from the bundled `qrcode` dependency: CSP is `script-src 'self'` and the secret must not go to a third-party QR service. */
  import QRCode from "qrcode";
  import { onMount } from "svelte";
  import { Button, Field, Modal, TextInput } from "#lib/components/ui";
  import { t } from "#lib/i18n";
  import { ApiError, apiErrorMessage } from "#lib/api/client";
  import { confirmTotpEnrollment, startTotpEnrollment } from "#lib/api/mfa";
  import { ConfirmationCancelledError, type ConfirmFactor } from "#lib/services/keyEnvelopeService";

  interface Props {
    onEnrolled: (backupCodes: string[]) => void;
    /** Offered when this browser can create a passkey instead (issue #72). */
    onUsePasskey?: () => void;
    /** Set for an account that already has its factors: one of them is confirmed first. The first set-up has none. */
    confirmFactor?: ConfirmFactor;
    onCancel?: () => void;
  }

  let { onEnrolled, onUsePasskey, confirmFactor, onCancel }: Props = $props();

  let otpauthUri = "";
  let qrDataUrl = $state("");
  let manualKey = $state("");
  let code = $state("");
  let errorMsg = $state("");
  let isWorking = $state(false);

  onMount(async () => {
    try {
      otpauthUri = await startTotpEnrollment();
      qrDataUrl = await QRCode.toDataURL(otpauthUri, { errorCorrectionLevel: "M", margin: 1 });
      manualKey = new URL(otpauthUri).searchParams.get("secret") ?? "";
    } catch {
      errorMsg = $t("security.enroll.failed");
    }
  });

  async function confirm() {
    if (!code.trim() || isWorking) {
      return;
    }
    isWorking = true;
    errorMsg = "";
    try {
      const entered = code.trim();
      onEnrolled(await (confirmFactor ? confirmFactor((confirmation) => confirmTotpEnrollment(entered, confirmation)) : confirmTotpEnrollment(entered)));
    } catch (err) {
      if (err instanceof ConfirmationCancelledError) return;
      const wrongCode = err instanceof ApiError && err.code === "ERR_MFA_INVALID_CODE";
      errorMsg = wrongCode ? $t("security.enroll.invalid") : apiErrorMessage(err, $t("security.enroll.notSaved"));
    } finally {
      isWorking = false;
    }
  }
</script>

<Modal
  open={true}
  size="medium"
  title={$t(confirmFactor ? "security.panel.addTotp" : "security.enroll.title")}
  closeOnBackdrop={false}
  closeOnEscape={false}
  closing={isWorking}
  onClose={onCancel}
>
  <form class="flex flex-col gap-4" onsubmit={(e) => { e.preventDefault(); confirm(); }}>
    <p class="text-sm text-muted">{$t(confirmFactor ? "security.enroll.introExtra" : "security.enroll.intro")}</p>

    <p class="text-sm text-content">{$t("security.enroll.step1")}</p>

    {#if qrDataUrl}
      <img
        src={qrDataUrl}
        alt=""
        class="mx-auto h-48 w-48 rounded-md bg-surface-raised p-2"
        width="192"
        height="192"
      />
    {/if}

    {#if manualKey}
      <div class="min-w-0">
        <p class="m-0 text-xs text-muted">{$t("security.enroll.manualHint")}</p>
        <code
          class="mt-1 block overflow-x-auto rounded-md bg-surface-inset px-3 py-2
                 font-mono text-xs tracking-widest text-content select-all"
        >
          {manualKey}
        </code>
      </div>
    {/if}

    <p class="text-sm text-content">{$t("security.enroll.step2")}</p>

    <Field label={$t("security.enroll.codeLabel")} error={errorMsg}>
      <TextInput
        bind:value={code}
        placeholder="000000"
        class="font-mono text-lg tracking-widest"
      />
    </Field>
  </form>

  {#snippet footer()}
      {#if onUsePasskey}
        <Button severity="secondary" disabled={isWorking} onClick={onUsePasskey}>
          {$t("security.enrollPasskey.usePasskey")}
        </Button>
      {/if}
      <Button disabled={isWorking || !code.trim()} loading={isWorking} onClick={confirm}>
        {isWorking ? $t("security.enroll.working") : $t("security.enroll.confirm")}
      </Button>

  {/snippet}
</Modal>
