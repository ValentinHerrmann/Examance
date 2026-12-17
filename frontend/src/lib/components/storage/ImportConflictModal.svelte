<script lang="ts">
  // Asks which version of each colliding record wins. Mounted once in the root layout, driven by `conflictPrompt`; nothing is written until every conflict has a decision, so cancelling is free.
  import { t, tOptional } from '#lib/i18n';
  import { faCheck } from '@fortawesome/free-solid-svg-icons';
  import { Modal, Button, Icon } from '#lib/components/ui';
  import { conflictPrompt } from '#lib/stores/conflictPrompt';
  import { askConfirm } from '#lib/stores/appDialogs';
  import {
    applyToAll,
    type ArchiveConflict,
    type ConflictChoice,
    type DecisionMap,
  } from '#lib/archive/conflicts';

  const CHOICES: { choice: ConflictChoice; label: 'storagePolicy.conflict.choiceKeepExisting' | 'storagePolicy.conflict.choiceTakeImported' | 'storagePolicy.conflict.choiceImportAsCopy' }[] = [
    { choice: 'keep-existing', label: 'storagePolicy.conflict.choiceKeepExisting' },
    { choice: 'take-imported', label: 'storagePolicy.conflict.choiceTakeImported' },
    { choice: 'import-as-copy', label: 'storagePolicy.conflict.choiceImportAsCopy' },
  ];

  let decisions: DecisionMap = $state.raw(new Map());
  let activeIndex = $state(0);

  let prompt = $derived($conflictPrompt);
  let conflicts = $derived(prompt?.conflicts ?? []);
  let active = $derived(conflicts[activeIndex] as ArchiveConflict | undefined);
  let decidedCount = $derived(conflicts.filter((c) => decisions.has(c.id)).length);
  let textDiffers = $derived(!!active?.textDiff && active.textDiff.existing !== active.textDiff.imported);

  const allows = (c: ArchiveConflict, choice: ConflictChoice) =>
    choice === 'keep-existing' || (choice === 'import-as-copy' ? c.allowCopy : c.allowTake);
  // "Apply to all" offers a choice only when at least one conflict accepts it; the rest fall back to keep.
  const offeredForAll = (choice: ConflictChoice) => conflicts.some((c) => allows(c, choice));

  const kindLabel = (kind: string) => $tOptional(`storagePolicy.conflict.kind.${kind}`) ?? kind;
  const fieldLabel = (key: string) => $tOptional(`storagePolicy.conflict.field.${key}`) ?? key;

  function choose(conflict: ArchiveConflict, choice: ConflictChoice) {
    decisions = new Map(decisions).set(conflict.id, { id: conflict.id, kind: conflict.kind, choice });
    const next = conflicts.findIndex((c, i) => i > activeIndex && !decisions.has(c.id));
    if (next !== -1) activeIndex = next;
  }

  function close(settle: (p: NonNullable<typeof prompt>) => void) {
    if (prompt) settle(prompt);
    conflictPrompt.set(null);
    decisions = new Map();
    activeIndex = 0;
  }

  async function handleCancel() {
    if (!(await askConfirm($t('storagePolicy.conflict.cancelConfirm'), { severity: 'danger' }))) return;
    close((p) => p.reject(new Error($t('workspace.archive.importCancelled'))));
  }
</script>

<Modal open={!!prompt} size="large" title={$t('storagePolicy.conflict.title')} onClose={handleCancel}>
  <p class="text-sm text-muted">{$t('storagePolicy.conflict.subtitle')}</p>
  {#if prompt?.identicalCount}
    <p class="mt-1 text-xs text-muted">
      {$t('storagePolicy.conflict.identicalSkipped', { count: prompt.identicalCount })}
    </p>
  {/if}

  <div class="mt-3 flex flex-wrap items-center gap-2 text-xs">
    <span class="text-muted">{$t('storagePolicy.conflict.applyToAll')}:</span>
    {#each CHOICES.filter((c) => offeredForAll(c.choice)) as { choice, label }}
      <Button size="sm" variant="outlined" severity="secondary" onClick={() => (decisions = applyToAll(conflicts, choice, decisions))}>
        {$t(label)}
      </Button>
    {/each}
  </div>

  <div class="mt-4 grid grid-cols-1 gap-4 @3xl:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
    <ul class="max-h-72 min-w-0 overflow-y-auto rounded-md border border-line @3xl:max-h-104">
      {#each conflicts as conflict, i (conflict.kind + conflict.id)}
        <li>
          <button
            type="button"
            class="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm
                   {i === activeIndex ? 'bg-surface-inset text-content' : 'text-muted'}"
            onclick={() => (activeIndex = i)}
          >
            <span class="min-w-0 truncate">
              <span class="text-xs text-muted">{kindLabel(conflict.kind)}</span>
              {conflict.title}
            </span>
            {#if decisions.has(conflict.id)}<Icon icon={faCheck} class="shrink-0 text-xs text-accent" />{/if}
          </button>
        </li>
      {/each}
    </ul>

    {#if active}
      <div class="min-w-0">
        <h4 class="text-sm font-semibold text-content">{kindLabel(active.kind)} — {active.title}</h4>

        <div class="mt-2 overflow-x-auto rounded-md border border-line">
          <table class="w-full table-fixed text-sm">
            <thead class="border-b border-line text-left text-xs text-muted">
              <tr>
                <th class="w-1/4 px-3 py-2"></th>
                <th class="px-3 py-2">{$t('storagePolicy.conflict.columnExisting')}</th>
                <th class="px-3 py-2">{$t('storagePolicy.conflict.columnImported')}</th>
              </tr>
            </thead>
            <tbody>
              {#each active.fields as field (field.key)}
                <tr class="border-b border-line/50 {field.differs ? 'bg-warning/5' : ''}">
                  <td class="px-3 py-2 align-top text-muted">{fieldLabel(field.key)}</td>
                  <td class="break-words px-3 py-2 align-top {field.differs ? 'text-content' : 'text-muted'}">
                    {field.existing ?? $t('storagePolicy.conflict.noValue')}
                  </td>
                  <td class="break-words px-3 py-2 align-top {field.differs ? 'font-medium text-accent' : 'text-muted'}">
                    {field.imported ?? $t('storagePolicy.conflict.noValue')}
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>

        {#if textDiffers && active.textDiff}
          <h5 class="mt-4 text-xs font-semibold text-muted">
            {$t('storagePolicy.conflict.textDiffHeading')}
          </h5>
          <div class="mt-1 grid grid-cols-2 gap-2">
            {#each [active.textDiff.existing, active.textDiff.imported] as text, i}
              <pre class="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-md border border-line
                          bg-surface-sunken p-2 text-xs leading-snug {i ? 'text-content' : 'text-muted'}">{text}</pre>
            {/each}
          </div>
        {/if}

        <div class="mt-4 flex flex-wrap gap-2">
          {#each CHOICES as { choice, label }}
            {#if allows(active, choice)}
              <Button
                severity={decisions.get(active.id)?.choice === choice ? 'primary' : 'secondary'}
                onClick={() => active && choose(active, choice)}
              >
                {$t(label)}
              </Button>
            {/if}
          {/each}
        </div>
        {#if !active.allowCopy}
          <p class="mt-2 text-xs text-muted">{$t('storagePolicy.conflict.copyNotAllowed')}</p>
        {/if}
        {#if !active.allowTake}
          <p class="mt-2 text-xs text-muted">{$t('storagePolicy.conflict.takeNotAllowed')}</p>
        {/if}
      </div>
    {/if}
  </div>

  {#snippet footer()}
    <span class="mr-auto text-xs text-muted">
      {$t('storagePolicy.conflict.counter', { decided: decidedCount, total: conflicts.length })}
    </span>
    <Button variant="outlined" severity="secondary" onClick={handleCancel}>{$t('storagePolicy.conflict.cancel')}</Button>
    <Button
      disabled={decidedCount < conflicts.length}
      onClick={() => close((p) => p.resolve(decisions))}
    >
      {$t('storagePolicy.conflict.apply')}
    </Button>
  {/snippet}
</Modal>
