<script lang="ts">
  // The step's own address opens the tab with open items: MC first, then AI suggestions, else MC (issue #368).
  import { goto } from "$app/navigation";
  import { page } from "$app/state";
  import { untrack } from "svelte";
  import { aiCheckHref, mcCheckHref } from "#lib/utils/links";
  import { summarizeMcCheck } from "#lib/grading/mcVerification";
  import { useCheckStats } from "#lib/grading/checkStats.svelte";
  import { Spinner } from "#lib/components/ui";
  import { t } from "#lib/i18n";

  const check = useCheckStats();
  let examId = $derived(page.params.id || "");

  $effect.pre(() => {
    const stats = check.stats;
    const failed = check.errorMsg;
    if (!stats && !failed) return;
    untrack(() => {
      const s = stats ? summarizeMcCheck(stats.items, stats.agentItems) : null;
      const toAi = !!s && s.open - s.agentOpen === 0 && s.agentOpen > 0;
      void goto(toAi ? aiCheckHref(examId) : mcCheckHref(examId), { replaceState: true });
    });
  });
</script>

<div class="p-8 text-center text-sm text-muted"><Spinner class="mr-2" />{$t("scanning.verify.loading")}</div>
