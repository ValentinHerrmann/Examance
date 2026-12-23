<script lang="ts">
  /** The server accepted the password, but it no longer opens the data (as after a reset): recover with the code or a PRF passkey, or start over. Hands the opened vault back; `/unlock` finishes the sign-in and shows a new recovery code once. */
  import { FactorConfirmDialog, RecoveryUnlockDialog } from "#lib/components/security";
  import type { OpenedBy } from "#lib/auth/passkeyDevice";
  import { passkeyAssertion } from "#lib/services/secondFactor";
  import {
    EnvelopeFactorMissingError,
    openAcceptingChange,
    openWithPasskey,
    openWithRecoveryCode,
    rewrapForNewPassword,
    startFreshVault,
    type OpenedVault,
  } from "#lib/services/keyEnvelopeService";

  interface Props {
    teacherId: string;
    /** The server-checked password: the new wraps are sealed under it. */
    password: string;
    canUsePasskeys: boolean;
    confirmEnvelopeChange: () => Promise<boolean>;
    onOpened: (vault: OpenedVault, via: OpenedBy) => Promise<void>;
  }

  let { teacherId, password, canUsePasskeys, confirmEnvelopeChange, onOpened }: Props = $props();

  let confirmDialog: FactorConfirmDialog;

  // The key never changes, so every existing exam, scan and score stays readable; the code just used is spent and replaced.
  async function withCode(recoveryCode: string) {
    const vault = await openAcceptingChange(() => openWithRecoveryCode(teacherId, recoveryCode), confirmEnvelopeChange);
    const newRecoveryCode = await rewrapForNewPassword(teacherId, vault, password, confirmDialog.confirm);
    await onOpened({ ...vault, newRecoveryCode }, "recovery");
  }

  // A reset invalidates only the password wrap, so a PRF passkey still recovers everything. Offered before the route that gives data up.
  async function withPasskey() {
    const { unwrap } = await passkeyAssertion();
    if (!unwrap) {
      // No PRF result: reported as the missing wrap it amounts to, so the dialog can say which passkeys *can* open the data.
      throw new EnvelopeFactorMissingError("passkey");
    }
    const vault = await openAcceptingChange(
      () => openWithPasskey(teacherId, unwrap.credentialIdB64, unwrap.prfOutput),
      confirmEnvelopeChange,
    );
    await onOpened(vault, "passkey");
  }

  // Last resort: give up the old data key and start again under the current password. Irreversible; the dialog says so before calling this.
  async function startFresh() {
    await onOpened(await startFreshVault(teacherId, password, confirmDialog.confirm), "password");
  }
</script>

<RecoveryUnlockDialog
  onSubmit={withCode}
  onPasskey={canUsePasskeys ? withPasskey : undefined}
  onStartFresh={startFresh}
/>

<FactorConfirmDialog bind:this={confirmDialog} />
