<script lang="ts">
  import { createLoadGuard } from '#lib/utils/loadGuard';
  import { untrack } from 'svelte';
  import { get } from 'svelte/store';
  import { t } from '#lib/i18n';
  import { Checkbox } from '#lib/components/ui';
  import { statisticsRepository } from '#lib/repositories/statisticsRepository';
  import { sessionStore } from '#lib/stores/session';

  /** The exam delete's "keep in my personal statistics" choice (issue #238), one for all exams deleted together (issue #261), shown only when one of them has a record; the caller sends it with `statisticsRepository.setKeep(records[examId], keep)` only after that exam's delete succeeded. */
  interface Props {
    /** Empty while the dialog is closed. */
    examIds: readonly string[];
    keep?: boolean;
    /** Exam id to its statistics record id, for the exams that have one. */
    records?: Record<string, string>;
  }

  let { examIds, keep = $bindable(true), records = $bindable({}) }: Props = $props();

  const loadGuard = createLoadGuard();

  async function load(ids: readonly string[]) {
    const isStale = loadGuard.begin();
    records = {};
    keep = true;
    if (!ids.length) return;
    const key = get(sessionStore).sessionKey;
    const found = await Promise.all(
      ids.map(async (id) => {
        try {
          const recordId = (await statisticsRepository.findByExam(id, key))?.id;
          return recordId ? ([id, recordId] as const) : null;
        } catch (err) {
          // Without the record the server keeps it (its default), which is the checked choice.
          console.warn('Kept statistics could not be read:', err);
          return null;
        }
      }),
    );
    if (!isStale()) records = Object.fromEntries(found.filter((pair) => pair !== null));
  }

  $effect.pre(() => {
    const ids = examIds.join(',');
    untrack(() => load(ids ? ids.split(',') : []));
  });
</script>

{#if Object.keys(records).length}
  <div class="mt-3">
    <Checkbox bind:checked={keep} label={$t('stats.keepOption.label')} />
    <p class="m-0 mt-1 text-sm text-muted">{$t('stats.keepOption.hint')}</p>
  </div>
{/if}
