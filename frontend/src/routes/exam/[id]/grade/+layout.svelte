<script lang="ts">
  import { moduleOn } from "#lib/modules/modules";
  // Digital grading (issues #236, #368): MC check, grading by exercise and the whole-exam review as route tabs over one shared check load; the pass, the full review and the MC item have their own back link and no tabs.
  import type { Snippet } from "svelte";
  import { onMount, untrack } from "svelte";
  import { page } from "$app/state";
  import { browser } from "$app/env";
  import { afterNavigate, goto } from "$app/navigation";
  import { get } from "svelte/store";
  import { faListCheck, faPenToSquare, faUserCheck } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Tabs } from "#lib/components/ui";
  import { fullReviewStartHref, gradingStartHref, mcCheckHref } from "#lib/utils/links";
  import { sessionStore, isUnlocked, awaitSessionReady } from "#lib/stores/session";
  import { examMcState } from "#lib/stores/shell";
  import { summarizeMcCheck } from "#lib/grading/mcVerification";
  import { CheckStats, provideCheckStats } from "#lib/grading/checkStats.svelte";

  let { children }: { children?: Snippet } = $props();

  let examId = $derived(page.params.id || "");
  const check = provideCheckStats(new CheckStats());

  let path = $derived(page.url.pathname.replace(/\/$/, ""));
  let params = $derived(page.url.searchParams);
  let onMc = $derived(path.endsWith("/grade/mc"));
  let onExercises = $derived(path.endsWith("/grade/exercises"));
  let onFull = $derived(path.endsWith("/grade/full"));
  // The grading views of the step's own address (pass, full review) need no check load; the landing, the tab pages and the MC item do.
  let gradingView = $derived(!onMc && !onExercises && !onFull && (params.has("exercise") || params.has("submissionId") || params.has("view")));
  let itemView = $derived(gradingView || (onMc && params.has("submissionId")));
  let active = $derived.by(() => {
    if (onMc) return "mc";
    return onFull ? "full" : "exercises";
  });

  let summary = $derived(check.stats ? summarizeMcCheck(check.stats.items, check.stats.agentItems) : null);
  let mcOpen = $derived(summary ? summary.open - summary.agentOpen : 0);

  // Item changes refresh too, so reviewed counts and queue order follow the teacher's last save.
  let refreshKey = $derived(`${examId}:${page.url.pathname}:${page.url.search}:${$sessionStore.sessionKey ? "unlocked" : "locked"}`);
  let lastRefreshedKey = "";

  function refreshIfStale() {
    if (!browser || !examId || gradingView || !get(sessionStore).sessionKey || refreshKey === lastRefreshedKey) return;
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
      label={$t("exam.sidebar.grade")}
      value={active}
      items={[
        // Without automatic MC detection (issue #219) MC points are typed like any other exercise.
        ...($moduleOn("omr") ? [{ id: "mc", label: $t("grading.tabs.mc"), href: mcCheckHref(examId), icon: faListCheck, ...(mcOpen ? { count: mcOpen } : {}) }] : []),
        // Pen grading scanned afterwards (issue #219): only the MC check is left here.
        ...($moduleOn("onscreen_grading")
          ? [
              { id: "exercises", label: $t("grading.tabs.exercises"), href: gradingStartHref(examId), icon: faPenToSquare, ...(summary?.agentOpen ? { count: summary.agentOpen } : {}) },
              { id: "full", label: $t("grading.tabs.full"), href: fullReviewStartHref(examId), icon: faUserCheck },
            ]
          : []),
      ]}
    />
  </div>
{/if}
{@render children?.()}
