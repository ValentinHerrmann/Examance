<script lang="ts">
  import { errorText } from '#lib/utils/errorText';
  import { maskEmail } from '#lib/utils/maskEmail';
  // Shown instead of the app while the signed-in account may not open this browser's workspace (lib/db/workspace.ts, owner binding). Nothing is read or written until the person decides. It names whose workspace this is and offers the way back in, plus a confirmed reset as the last resort.
  import { onMount } from 'svelte';
  import { t } from '#lib/i18n';
  import { Alert, Button, Checkbox } from '#lib/components/ui';
  import { lockSession } from '#lib/db/hygiene';
  import { describeWorkspace, resetWorkspaceForCurrentSession, type WorkspaceSummary } from '#lib/db/workspace';
  import type { WorkspaceBlockReason } from '#lib/stores/workspaceState';

  interface Props {
    reason: WorkspaceBlockReason;
  }

  let { reason }: Props = $props();

  // Literal keys per case, so a missing translation is a type error.
  const COPY = {
    legacyLocal: {
      title: 'storagePolicy.workspace.blocked.legacyLocal.title',
      body: 'storagePolicy.workspace.blocked.legacyLocal.body',
      primary: 'storagePolicy.workspace.blocked.legacyLocal.primary',
      reset: 'storagePolicy.workspace.blocked.legacyLocal.reset',
      resetButton: 'storagePolicy.workspace.blocked.legacyLocal.resetButton',
    },
    accountOwned: {
      title: 'storagePolicy.workspace.blocked.accountOwned.title',
      body: 'storagePolicy.workspace.blocked.accountOwned.body',
      primary: 'storagePolicy.workspace.blocked.accountOwned.primary',
      reset: 'storagePolicy.workspace.blocked.accountOwned.reset',
      resetButton: 'storagePolicy.workspace.blocked.accountOwned.resetButton',
    },
    unknownOwner: {
      title: 'storagePolicy.workspace.blocked.unknownOwner.title',
      body: 'storagePolicy.workspace.blocked.unknownOwner.body',
      primary: 'storagePolicy.workspace.blocked.unknownOwner.primary',
      reset: 'storagePolicy.workspace.blocked.unknownOwner.reset',
      resetButton: 'storagePolicy.workspace.blocked.unknownOwner.resetButton',
    },
    pendingWrites: {
      title: 'storagePolicy.workspace.blocked.pendingWrites.title',
      body: 'storagePolicy.workspace.blocked.pendingWrites.body',
      primary: 'storagePolicy.workspace.blocked.pendingWrites.primary',
      reset: 'storagePolicy.workspace.blocked.pendingWrites.reset',
      resetButton: 'storagePolicy.workspace.blocked.pendingWrites.resetButton',
    },
  } as const;

  let summary = $state.raw<WorkspaceSummary | null>(null);
  let confirmed = $state(false);
  let busy = $state(false);
  let errorMsg = $state('');

  let variant = $derived.by((): keyof typeof COPY => {
    if (reason === 'legacy-local') return 'legacyLocal';
    if (reason === 'pending-writes') return 'pendingWrites';
    return summary?.accountEmail ? 'accountOwned' : 'unknownOwner';
  });
  let copy = $derived(COPY[variant]);
  // Shortened: its owner recognises it, and whoever else signs in here does not learn the address.
  let owner = $derived(summary?.accountEmail ? maskEmail(summary.accountEmail) : '?');
  // Results kept only in this browser are lost for good by a reset.
  let losesLocalResults = $derived((summary?.localResults ?? 0) > 0);

  onMount(async () => {
    try {
      summary = await describeWorkspace();
    } catch (err) {
      // Without a summary the page names no owner, which still offers both ways out.
      console.warn('Workspace could not be described:', err);
    }
  });

  async function handleReset() {
    busy = true;
    errorMsg = '';
    try {
      await resetWorkspaceForCurrentSession();
      window.location.href = '/';
    } catch (err) {
      errorMsg = errorText(err);
    } finally {
      busy = false;
    }
  }
</script>

{#if reason === 'error'}
  <div class="mx-auto w-full max-w-form space-y-4 rounded-xl border border-line bg-surface-raised p-6">
    <h1 class="m-0 text-lg font-semibold text-content">{$t('storagePolicy.workspace.blocked.error.title')}</h1>
    <p class="m-0 text-sm text-muted">{$t('storagePolicy.workspace.blocked.error.body')}</p>
    <div class="flex flex-wrap gap-2">
      <Button onClick={() => window.location.reload()}>{$t('storagePolicy.workspace.blocked.error.retry')}</Button>
      <Button variant="outlined" onClick={() => lockSession()}>{$t('storagePolicy.workspace.blocked.error.signOut')}</Button>
    </div>
  </div>
{:else}
<div class="mx-auto w-full max-w-form space-y-4 rounded-xl border border-line bg-surface-raised p-6">
  <h1 class="m-0 text-lg font-semibold text-content">{$t(copy.title, { owner })}</h1>
  <p class="m-0 text-sm text-muted">{$t(copy.body, { owner })}</p>

  <Button onClick={() => lockSession()}>{$t(copy.primary, { owner })}</Button>

  <div class="space-y-2 border-t border-line pt-4">
    <p class="m-0 text-sm text-muted">{$t(copy.reset, { owner })}</p>
    {#if losesLocalResults}
      <p class="m-0 text-sm text-warning-fg">{$t('storagePolicy.workspace.blocked.resultsLoss')}</p>
    {/if}
    <Checkbox bind:checked={confirmed} label={$t('storagePolicy.workspace.blocked.resetConfirm')} />
    <Button severity="danger" variant="outlined" disabled={!confirmed} loading={busy} onClick={handleReset}>
      {$t(copy.resetButton)}
    </Button>
  </div>

  {#if errorMsg}
    <Alert severity="danger" class="whitespace-pre-wrap">{errorMsg}</Alert>
  {/if}
</div>
{/if}
