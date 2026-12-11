<script lang="ts">
  /** Home (issue #375, docs/dev/ui_shell.md): my courses with "Enter grade", the newest exams with their next step, and open tasks. The exam list itself is `/exams`. */
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { goto } from "$app/navigation";
  import { t } from "#lib/i18n";
  import { Alert, PageHeader, PageShell, Spinner } from "#lib/components/ui";
  import DashboardSessionState from "#lib/components/dashboard/DashboardSessionState.svelte";
  import OnboardingEmptyState from "#lib/components/dashboard/OnboardingEmptyState.svelte";
  import HomeCourses from "#lib/components/home/HomeCourses.svelte";
  import HomeRecentExams from "#lib/components/home/HomeRecentExams.svelte";
  import HomeTasks from "#lib/components/home/HomeTasks.svelte";
  import { homeView, loadHome, shownTasks, type HomeParts } from "#lib/home/homeData";
  import { moduleOn } from "#lib/modules/modules";
  import { scheduleExamMirror } from "#lib/services/examSync";
  import { capabilitiesStore } from "#lib/stores/capabilities";
  import { awaitSessionReady, isUnlocked, sessionStore } from "#lib/stores/session";
  import { createLoadGuard } from "#lib/utils/loadGuard";

  // Parts arrive one by one (issue #414): the page shows each as it settles, a pending one as loading, never as zero.
  let parts = $state.raw<HomeParts>({});
  let initializing = $state(true);
  const guard = createLoadGuard();
  let view = $derived(homeView(parts, $capabilitiesStore?.rosterReminderMonths));

  async function refresh() {
    const isStale = guard.begin();
    const key = get(sessionStore).sessionKey;
    parts = {};
    await loadHome(key, (patch) => {
      if (!isStale()) parts = { ...parts, ...patch };
    });
    // The full exam mirror (offline copy, analytics links) refreshes only after the page settled.
    if (!isStale()) scheduleExamMirror(key);
  }

  onMount(async () => {
    try {
      await awaitSessionReady();
      if (!$isUnlocked) {
        void goto("/unlock");
        return;
      }
      // The page shell shows at once; each part fills in as it arrives.
      initializing = false;
      await refresh();
    } finally {
      initializing = false;
    }
  });
</script>

<svelte:head>
  <title>{$t("home.title")} — Examance</title>
</svelte:head>

<PageShell width="fluid">
  {#if initializing}
    <DashboardSessionState mode="loading" />
  {:else if !$isUnlocked}
    <DashboardSessionState mode="locked" />
  {:else}
    <PageHeader title={$t("home.title")} subtitle={$t("home.subtitle")} helpTopic="gettingStarted" />
    {#if view.loading}
      <p class="mb-4 mt-0 flex items-center gap-2 text-sm text-muted" role="status"><Spinner />{$t("home.loadingData")}</p>
    {/if}
    {#if view.examsFailed || view.rosterFailed}<Alert severity="danger" class="mb-6">{$t("home.loadFailed")}</Alert>{/if}
    {#if view.empty}
      <OnboardingEmptyState onAdded={refresh} />
    {:else}
      <div class="flex flex-col gap-8" aria-busy={view.loading}>
        <HomeTasks tasks={shownTasks(view.tasks, $moduleOn)} loading={view.loading} />
        {#if $moduleOn("courses")}
          <HomeCourses courses={view.courses} total={view.courseCount} loading={view.rosterLoading} />
        {/if}
        <HomeRecentExams exams={view.exams} total={view.examCount} stats={view.stats} studentCounts={view.studentCounts} loading={view.examsLoading} countsLoading={view.countsLoading} />
      </div>
    {/if}
  {/if}
</PageShell>
