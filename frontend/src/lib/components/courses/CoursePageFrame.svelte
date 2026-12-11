<script lang="ts">
  /** The frame of every course page (issues #374, #375, #389): page title, the load error with retry, the spinner, the missing-course notice, then the slim header (title and subtitle on one line), the route tabs with the page's buttons beside them and the archived note; `children` gets the loaded course. */
  import type { Snippet } from "svelte";
  import { t } from "#lib/i18n";
  import { Alert, Button, PageHeader, PageShell, Spinner } from "#lib/components/ui";
  import CourseTabs from "#lib/components/courses/CourseTabs.svelte";
  import type { CourseRecord } from "#lib/db/schema";
  import type { CourseTab } from "#lib/utils/links";
  import type { HelpTopicId } from "#lib/help/topics";

  interface Props {
    courseId: string;
    /** The loaded course; undefined while loading or when it does not exist. */
    course: CourseRecord | undefined;
    loading: boolean;
    loadError: string;
    /** Title of the load-error alert. */
    errorTitle: string;
    /** The browser tab's title while no course is loaded. */
    fallbackTitle: string;
    active: CourseTab;
    subtitle?: string;
    helpTopic: HelpTopicId;
    onRetry: () => void;
    actions?: Snippet;
    /** The page fills the screen itself (the grade table): no bottom padding from md up, so it reaches the footer. */
    fill?: boolean;
    children: Snippet<[CourseRecord]>;
  }

  let { courseId, course, loading, loadError, errorTitle, fallbackTitle, active, subtitle = undefined, helpTopic, onRetry, actions, fill = false, children }: Props = $props();
</script>

<svelte:head>
  <title>{course?.title ?? fallbackTitle} — Examance</title>
</svelte:head>

<PageShell width="fluid" class={fill ? "md:pb-0!" : ""}>
  {#if loadError}
    <Alert severity="danger" title={errorTitle}>
      <p class="m-0">{loadError}</p>
      {#snippet actions()}<Button size="sm" variant="outlined" onClick={onRetry}>{$t("common.retry")}</Button>{/snippet}
    </Alert>
  {:else if loading}
    <div class="flex justify-center py-8"><Spinner /></div>
  {:else if !course}
    <Alert severity="warning" title={$t("courses.detail.notFound")}>
      <a href="/courses" class="text-accent">{$t("courses.detail.back")}</a>
    </Alert>
  {:else}
    <PageHeader level="h1" title={course.title} {subtitle} subtitleInline back={{ href: "/courses", label: $t("courses.detail.back") }} {helpTopic} />
    <CourseTabs {courseId} {active} {actions} />
    {#if course.archivedAt}<Alert severity="info" class="mb-4">{$t("courses.detail.archivedNote")}</Alert>{/if}
    {@render children(course)}
  {/if}
</PageShell>
