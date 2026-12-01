<script lang="ts">
  // The step "Check automatic results" (issue #368): MC detections and AI point suggestions as route tabs over one shared load.
  import type { Snippet } from "svelte";
  import { onMount, untrack } from "svelte";
  import { page } from "$app/state";
  import { browser } from "$app/env";
  import { afterNavigate, goto } from "$app/navigation";
  import { get } from "svelte/store";
  import { faListCheck, faRobot } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Tabs } from "#lib/components/ui";
  import { aiCheckHref, mcCheckHref } from "#lib/utils/links";
  import { sessionStore, isUnlocked, awaitSessionReady } from "#lib/stores/session";
  import { examMcState } from "#lib/stores/shell";
  import { summarizeMcCheck } from "#lib/grading/mcVerification";
  import { CheckStats, provideCheckStats } from "#lib/grading/checkStats.svelte";

  let { children }: { children?: Snippet } = $props();

  let examId = $derived(page.params.id || "");
  const check = provideCheckStats(new CheckStats());

  let active = $derived(page.url.pathname.endsWith("/check/ai") ? "ai" : "mc");
  // An item view (MC item; an old AI review link on its way to the exercise pass) has its own back link and no tabs.
  let itemView = $derived(page.url.searchParams.has("submissionId") && (active === "mc" || page.url.searchParams.has("exerciseId")));

  let summary = $derived(check.stats ? summarizeMcCheck(check.stats.items, check.stats.agentItems) : null);
  let mcOpen = $derived(summary ? summary.open - summary.agentOpen : 0);

  // Item changes refresh too, so reviewed counts and queue order follow the teacher's last save.
  let refreshKey = $derived(`${examId}:${page.url.pathname}:${page.url.search}:${$sessionStore.sessionKey ? "unlocked" : "locked"}`);
  let lastRefreshedKey = "";

  function refreshIfStale() {
    if (!browser || !examId || !get(sessionStore).sessionKey || refreshKey === lastRefreshedKey) return;
    lastRefreshedKey = refreshKey;
    check.examId = examId;
    void check.refresh();
  }

  afterNavigate(refreshIfStale);

  onMount(async () => {
    await awaitSessionReady();
    if (!get(isUnlocked)) await goto("/unlock");
  });

  $effect.pre(() => {
    const key = refreshKey;
    if (key) untrack(refreshIfStale);
  });

  // Step badge: the same counts the exam layout reads from the scans, kept current while checking (issue #212).
  $effect.pre(() => {
    const id = examId;
    const s = summary;
    if (s) untrack(() => examMcState.set({ examId: id, ...s }));
  });
</script>

{#if !itemView}
  <div class="px-3 pt-2 xl:px-6 xl:pt-3">
    <Tabs
      compact
      label={$t("exam.sidebar.verify")}
      value={active}
      items={[
        { id: "mc", label: $t("scanning.check.tabMc"), href: mcCheckHref(examId), icon: faListCheck, ...(mcOpen ? { count: mcOpen } : {}) },
        { id: "ai", label: $t("scanning.check.tabAi"), href: aiCheckHref(examId), icon: faRobot, ...(summary?.agentOpen ? { count: summary.agentOpen } : {}) },
      ]}
    />
  </div>
{/if}
{@render children?.()}
