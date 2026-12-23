<script lang="ts">
  import { onDestroy } from "svelte";
  import { beforeNavigate } from "$app/navigation";
  /** Asks for the second sign-in factor again when a request of a signed-in teacher needs it (a new data key or recovery code). A refused factor keeps the dialog open; everything else goes back to the caller. */
  import { passkeyFailureText } from "#lib/auth/signInErrors";
  import { ApiError } from "#lib/api/client";
  import { fetchMfaStatus, type FactorConfirmation, type FactorKind } from "#lib/api/mfa";
  import { t } from "#lib/i18n";
  import { Modal } from "#lib/components/ui";
  import { ConfirmationCancelledError } from "#lib/services/keyEnvelopeService";
  import { codeFactorError, passkeyConfirmation } from "#lib/services/secondFactor";
  import { mayGuardLeave } from "#lib/stores/navigationStore";
  import FactorChooser from "./FactorChooser.svelte";

  type Send = (confirmation?: FactorConfirmation) => Promise<void>;

  /** The server's refusals another attempt can fix. */
  const RETRY = new Set(["ERR_MFA_INVALID_CODE", "ERR_MFA_CODE_ALREADY_USED", "ERR_PASSKEY_FAILED", "ERR_ACCOUNT_LOCKED"]);

  let open = $state.raw<{ send: Send; resolve: () => void; reject: (reason: unknown) => void } | null>(null);
  let available = $state.raw<FactorKind[]>([]);
  let errorMsg = $state("");
  // The request is on its way: closing could no longer stop it, so the dialog stays until the answer is there.
  let saving = $state(false);

  /** Resolves once `send` went through (`ConfirmKeyChange`). The server decides whether it asks: the dialog opens only when it wants a factor. */
  export async function confirm(send: Send): Promise<void> {
    try {
      return await send();
    } catch (err) {
      if (!(err instanceof ApiError && err.code === "ERR_CONFIRMATION_REQUIRED")) throw err;
    }
    const { enrolled } = await fetchMfaStatus();
    if (saving) throw new ConfirmationCancelledError();
    cancel();
    available = enrolled.filter((factor) => factor !== "password").sort((a, b) => Number(b === "passkey") - Number(a === "passkey"));
    errorMsg = "";
    return new Promise((resolve, reject) => (open = { send, resolve, reject }));
  }

  function cancel() {
    if (saving) return;
    open?.reject(new ConfirmationCancelledError());
    open = null;
  }

  onDestroy(cancel);
  // Leaving the page would lose the answer, e.g. a new recovery code that is shown only once.
  beforeNavigate((nav) => {
    if (saving && mayGuardLeave(true, nav.to?.url)) nav.cancel();
  });

  async function attempt(prove: () => FactorConfirmation | Promise<FactorConfirmation>, legacy = false) {
    const asked = open;
    if (!asked || saving) return;
    errorMsg = "";
    let confirmation: FactorConfirmation;
    try {
      confirmation = await prove();
    } catch (err) {
      if (open === asked) errorMsg = passkeyFailureText(err, legacy);
      return;
    }
    // Closed while the passkey prompt was open: that was the answer.
    if (open !== asked || saving) return;
    saving = true;
    try {
      await asked.send(confirmation);
      asked.resolve();
      open = null;
    } catch (err) {
      const code = err instanceof ApiError ? err.code : "";
      if (RETRY.has(code)) {
        errorMsg = code === "ERR_PASSKEY_FAILED" ? passkeyFailureText(err, legacy) : codeFactorError(err);
      } else {
        asked.reject(err);
        open = null;
      }
    } finally {
      saving = false;
    }
  }

  const passkey = (legacy: boolean) => attempt(() => passkeyConfirmation({ legacy }), legacy);
</script>

<Modal open={open !== null} size="small" title={$t("security.confirm.title")} closing={saving} onClose={cancel}>
  <p class="m-0 mb-4 text-sm text-muted">{$t("security.confirm.why")}</p>
  <FactorChooser
    {available}
    intro={$t("security.confirm.choose")}
    onTotp={(code, useBackupCode) => attempt(() => ({ factor: useBackupCode ? "backup_code" : "totp", code }))}
    onPassword={async () => {}}
    onPasskey={() => passkey(false)}
    onLegacyPasskey={() => passkey(true)}
    bind:errorMsg
  />
</Modal>
