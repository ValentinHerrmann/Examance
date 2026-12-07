<script lang="ts">
  /** Home (issue #375, docs/dev/ui_shell.md): my courses with "Enter grade", the newest exams with their next step, and open tasks. The exam list itself is `/exams`. */
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { goto } from "$app/navigation";
  import { t } from "#lib/i18n";
  import { Alert, PageHeader, PageShell } from "#lib/components/ui";
  import DashboardSessionState from "#lib/components/dashboard/DashboardSessionState.svelte";
  import OnboardingEmptyState from "#lib/components/dashboard/OnboardingEmptyState.svelte";
  import HomeCourses from "#lib/components/home/HomeCourses.svelte";
  import HomeRecentExams from "#lib/components/home/HomeRecentExams.svelte";
  import HomeTasks from "#lib/components/home/HomeTasks.svelte";
  import { loadHome, objectionTasks, type HomeData, type HomeTask } from "#lib/home/homeData";
  import { capabilitiesStore } from "#lib/stores/capabilities";
  import { awaitSessionReady, isUnlocked, sessionStore } from "#lib/stores/session";
  import { createLoadGuard } from "#lib/utils/loadGuard";

  let data = $state.raw<HomeData | null>(null);
  let objections = $state.raw<HomeTask[]>([]);
  let objectionsLoading = $state(false);
  let initializing = $state(true);
  const guard = createLoadGuard();

  async function refresh() {
    const isStale = guard.begin();
    const loaded = await loadHome(get(sessionStore).sessionKey, get(capabilitiesStore)?.rosterReminderMonths);
    if (isStale()) return;
    data = loaded;
    objectionsLoading = loaded.liveExams.length > 0;
    const found = await objectionTasks(loaded.liveExams);
    if (isStale()) return;
    objections = found;
    objectionsLoading = false;
  }

  onMount(async () => {
    try {
      await awaitSessionReady();
      if (!$isUnlocked) {
        void goto("/unlock");
        return;
      }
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
  {#if initializing && !data}
    <DashboardSessionState mode="loading" />
  {:else if !$isUnlocked}
    <DashboardSessionState mode="locked" />
  {:else if data}
    <PageHeader title={$t("home.title")} subtitle={$t("home.subtitle")} helpTopic="gettingStarted" />
    {#if data.examsFailed || data.rosterFailed}<Alert severity="danger" class="mb-6">{$t("home.loadFailed")}</Alert>{/if}
    {#if data.examCount === 0 && data.courseCount === 0 && !data.examsFailed && !data.rosterFailed}
      <OnboardingEmptyState onAdded={refresh} />
    {:else}
      <div class="flex flex-col gap-8">
        <HomeTasks tasks={[...data.tasks, ...objections]} loading={objectionsLoading} />
        <HomeCourses courses={data.courses} total={data.courseCount} />
        <HomeRecentExams exams={data.exams} total={data.examCount} stats={data.stats} studentCounts={data.studentCounts} />
      </div>
    {/if}
  {/if}
</PageShell>
