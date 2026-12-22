<script lang="ts">
  /** Asks for the second sign-in factor again before a signed-in teacher replaces the data key or the recovery code. A refused factor keeps the dialog open; everything else goes back to the caller. */
  import { passkeyFailureText } from "#lib/auth/signInErrors";
  import { ApiError } from "#lib/api/client";
  import { fetchMfaStatus, type FactorConfirmation, type FactorKind } from "#lib/api/mfa";
  import { t } from "#lib/i18n";
  import { Modal } from "#lib/components/ui";
  import { ConfirmationCancelledError } from "#lib/services/keyEnvelopeService";
  import { codeFactorError, passkeyConfirmation } from "#lib/services/secondFactor";
  import FactorChooser from "./FactorChooser.svelte";

  type Send = (confirmation: FactorConfirmation) => Promise<void>;

  /** The server's refusals another attempt can fix. */
  const RETRY = new Set(["ERR_MFA_INVALID_CODE", "ERR_MFA_CODE_ALREADY_USED", "ERR_PASSKEY_FAILED", "ERR_ACCOUNT_LOCKED"]);

  let open = $state.raw<{ send: Send; resolve: () => void; reject: (reason: unknown) => void } | null>(null);
  let available = $state.raw<FactorKind[]>([]);
  let errorMsg = $state("");

  /** Resolves once `send` went through with a confirmed factor (`ConfirmKeyChange`). */
  export async function confirm(send: Send): Promise<void> {
    open?.reject(new ConfirmationCancelledError());
    const { enrolled } = await fetchMfaStatus();
    available = enrolled.filter((factor) => factor !== "password").sort((a, b) => Number(b === "passkey") - Number(a === "passkey"));
    errorMsg = "";
    return new Promise((resolve, reject) => (open = { send, resolve, reject }));
  }

  function cancel() {
    open?.reject(new ConfirmationCancelledError());
    open = null;
  }

  async function attempt(prove: () => FactorConfirmation | Promise<FactorConfirmation>, legacy = false) {
    const asked = open;
    if (!asked) return;
    errorMsg = "";
    let confirmation: FactorConfirmation;
    try {
      confirmation = await prove();
    } catch (err) {
      errorMsg = passkeyFailureText(err, legacy);
      return;
    }
    try {
      await asked.send(confirmation);
      asked.resolve();
    } catch (err) {
      const code = err instanceof ApiError ? (err.code ?? "") : "";
      if (RETRY.has(code)) {
        errorMsg = code === "ERR_PASSKEY_FAILED" ? passkeyFailureText(err, legacy) : codeFactorError(err);
        return;
      }
      asked.reject(err);
    }
    if (open === asked) open = null;
  }

  const passkey = (legacy: boolean) => attempt(() => passkeyConfirmation({ legacy }), legacy);
</script>

<Modal open={open !== null} size="small" title={$t("security.confirm.title")} onClose={cancel}>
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
