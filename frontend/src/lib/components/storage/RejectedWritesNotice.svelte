<script lang="ts">
  import { Alert } from "#lib/components/ui";
  import { db } from "#lib/db/db";
  import { decryptExam } from "#lib/db/dbEncryption";
  import { t } from "#lib/i18n";
  import { rejectedWritesStore } from "#lib/services/offlineQueue";
  import { rejectedGroups } from "#lib/services/rejectedWrites";
  import { sessionStore } from "#lib/stores/session";

  /** Changes the server refused for good when they were sent again: how many, what they were about (as far as this browser knows) and why. */
  let groups = $derived(rejectedGroups($rejectedWritesStore.urls));
  let titles = $state<Record<string, string>>({});
  let affected = $derived(
    groups
      .map(({ examId, kinds }) => {
        const names = kinds.map((kind) => $t(`misc.rejectedWrites.kinds.${kind}`)).join(", ");
        if (!examId) return names;
        const title = titles[examId];
        return title ? $t("misc.rejectedWrites.exam", { title, names }) : names;
      })
      .join("; "),
  );

  $effect(() => {
    const key = $sessionStore.sessionKey;
    for (const { examId } of groups) if (examId) void readTitle(examId, key);
  });

  /** Only from this browser: an exam it does not hold stays unnamed. */
  async function readTitle(examId: string, key: CryptoKey | null) {
    const row = await db.exams.get(examId).catch(() => undefined);
    const title = row ? (await decryptExam(row, key)).title : undefined;
    if (title) titles[examId] = title;
  }
</script>

{#if $rejectedWritesStore.count > 0}
  <Alert severity="danger" title={$t("misc.rejectedWrites.heading")} class="mx-3 mt-2 sm:mx-4" onDismiss={() => rejectedWritesStore.set({ count: 0, lastMessage: "", urls: [] })}>
    {$t("misc.rejectedWrites.body", { count: $rejectedWritesStore.count })}
    {#if affected}{$t("misc.rejectedWrites.affected", { affected })}{/if}
    {$t("misc.rejectedWrites.reason", { message: $rejectedWritesStore.lastMessage })}
  </Alert>
{/if}
