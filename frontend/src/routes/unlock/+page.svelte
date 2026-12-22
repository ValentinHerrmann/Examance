<script lang="ts">
  import { onMount, untrack } from "svelte";
  import { t } from "#lib/i18n";
  import { Alert, Card, PageShell, Spinner } from "#lib/components/ui";
  import UnlockForm from "#lib/components/unlock/UnlockForm.svelte";
  import ResumeStep from "#lib/components/unlock/ResumeStep.svelte";
  import RecoveryStep from "#lib/components/unlock/RecoveryStep.svelte";
  import {
    EnvelopeChangedDialog,
    FactorChooser,
    LockoutNotice,
    PasskeyEnrollDialog,
    SetupCodesDialog,
    SigningInStep,
    TotpEnrollDialog,
    VaultUnlockStep,
  } from "#lib/components/security";
  import { workspaceStatusStore } from "#lib/stores/workspaceState";
  import WorkspaceBlocked from "#lib/components/storage/WorkspaceBlocked.svelte";
  import MaintenanceSignInNotice from "#lib/components/unlock/MaintenanceSignInNotice.svelte";
  import MaintenanceSignInPaused from "#lib/components/unlock/MaintenanceSignInPaused.svelte";
  import { maintenancePhase } from "#lib/stores/maintenanceStore";
  import { SignInFlow } from "#lib/auth/signInFlow.svelte";
  import { chooserFactors } from "#lib/auth/signInErrors";
  import { signOutFailed } from "#lib/auth/signOut";

  let envelopeDialog: EnvelopeChangedDialog;
  // Lets each open path ask once whether a changed key copy is the teacher's own doing (issue #180).
  const confirmEnvelopeChange = () => envelopeDialog.open();
  // From the second maintenance reminder on, the server refuses new sessions (issue #130); admins may still sign in.
  let signInPaused = $derived($maintenancePhase === "final" || $maintenancePhase === "down");
  const flow = new SignInFlow({ signInPaused: () => signInPaused, confirmEnvelopeChange });
  let factors = $derived(chooserFactors(flow.authStep, flow.canUsePasskeys));

  onMount(() => flow.mount());

  // A passkey is the preferred second factor: its prompt opens by itself, once per step. Cancelling leaves the chooser.
  $effect.pre(() => {
    const step = flow.authStep;
    const loading = flow.isLoading;
    const triedFor = flow.passkeyAutoTriedFor;
    if (
      step &&
      step.status === "factor_required" &&
      step.available.includes("passkey") &&
      flow.canUsePasskeys &&
      !loading &&
      triedFor !== step
    ) {
      untrack(() => {
        flow.passkeyAutoTriedFor = step;
        void flow.handlePasskey({ auto: true });
      });
    }
  });
</script>

<PageShell width="medium" center flush class="gap-4 py-3">
  <!-- Above the step: the cooloff can be hit from the form, the second factor and the vault prompt alike. -->
  <LockoutNotice class="mx-auto" />
  {#if $signOutFailed}
    <Alert severity="warning" class="mx-auto w-full max-w-form">{$t("auth.unlock.signOutFailed")}</Alert>
  {/if}

  {#if $workspaceStatusStore.state === "blocked"}
    <WorkspaceBlocked reason={$workspaceStatusStore.reason} />
  {:else if flow.isFinishing}
    <Card class="mx-auto w-full max-w-form sm:p-6">
      <SigningInStep email={flow.finishingEmail} />
    </Card>
  {:else if flow.checkingSession}
    <div class="flex justify-center py-6">
      <Spinner label={$t("auth.unlock.resume.checking")} class="text-2xl text-muted" />
    </div>
  {:else if flow.resumeAccount}
    <ResumeStep account={flow.resumeAccount} {confirmEnvelopeChange} onOpened={flow.handleResumed} onSignOut={flow.endResume} />
  {:else if flow.authStep && flow.authStep.status === "factor_required"}
    <!-- One factor is in; the password stays in memory, so this step replaces the form instead of routing. -->
    <Card class="mx-auto w-full max-w-form sm:p-6">
      {#if flow.factorNotice}
        <Alert severity="info" class="mb-4">{flow.factorNotice}</Alert>
      {/if}
      <FactorChooser
        available={factors}
        passkeyPending={flow.passkeyPending}
        onTotp={flow.handleSecondFactor}
        onPassword={flow.handlePasswordFactor}
        onPasskey={() => flow.handlePasskey()}
        onLegacyPasskey={() => flow.handlePasskey({ legacy: true })}
        bind:errorMsg={flow.factorErrorMsg}
      />
    </Card>
  {:else if flow.vaultLocked}
    <Card class="mx-auto w-full max-w-form sm:p-6">
      <VaultUnlockStep
        passkeyCanHeal={flow.passkeyToHeal !== null}
        onPassword={flow.handleVaultPassword}
        onRecoveryCode={flow.handleVaultRecovery}
      />
    </Card>
  {:else if signInPaused && !flow.adminSignIn}
    <MaintenanceSignInPaused onAdminSignIn={() => (flow.adminSignIn = true)} />
  {:else}
    <MaintenanceSignInNotice />
    <UnlockForm
      bind:email={flow.email}
      bind:password={flow.password}
      errorMsg={flow.errorMsg}
      infoMsg={flow.infoMsg}
      isLoading={flow.isLoading}
      onUnlock={flow.handleUnlock}
      onPasskey={flow.canUsePasskeys ? () => flow.handlePasskey() : undefined}
      onLegacyPasskey={flow.canUsePasskeys ? () => flow.handlePasskey({ legacy: true }) : undefined}
    />
  {/if}
</PageShell>

{#if flow.authStep && flow.authStep.status === "enroll_required"}
  {#if flow.enrollWithTotp}
    <TotpEnrollDialog
      onEnrolled={flow.handleEnrolled}
      onUsePasskey={flow.canUsePasskeys ? () => (flow.enrollWithTotp = false) : undefined}
    />
  {:else}
    <PasskeyEnrollDialog onEnrolled={() => flow.handleEnrolled(null)} onUseTotp={() => (flow.enrollWithTotp = true)} />
  {/if}
{/if}

{#if flow.pendingRecovery}
  <RecoveryStep
    teacherId={flow.pendingRecovery.teacherId}
    password={flow.password}
    canUsePasskeys={flow.canUsePasskeys}
    {confirmEnvelopeChange}
    onOpened={flow.handleRecovered}
  />
{/if}

<EnvelopeChangedDialog bind:this={envelopeDialog} />

{#if flow.showSetupCodes}
  <SetupCodesDialog
    afterSignIn
    backupCodes={flow.pendingBackupCodes}
    recoveryCode={flow.pendingRecoveryCode}
    onConfirm={flow.handleSetupCodesAcknowledged}
  />
{/if}
