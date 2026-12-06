<script lang="ts">
  /** One course on the Courses page and the home page (issues #374, #375): name, subject and school year, how many students are in it or left, and a direct way to enter a grade. */
  import { faPen } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Badge, Button, Card } from "#lib/components/ui";
  import type { CourseRecord } from "#lib/db/schema";
  import { courseStartHref, newGradeHref } from "#lib/utils/links";

  interface Props {
    course: CourseRecord;
    active: number;
    left: number;
    /** A line under the counts, e.g. the last grade's date. */
    note?: string;
  }

  let { course, active, left, note }: Props = $props();
  let canGrade = $derived(active > 0 && !course.archivedAt);
</script>

<Card class="flex h-full flex-col gap-2 transition-colors hover:border-line-hover">
  <a href={courseStartHref(course.id, active)} class="flex min-w-0 flex-1 flex-col gap-1 rounded-md no-underline focus-visible:outline-2">
    <span class="truncate text-base font-semibold text-content">{course.title}</span>
    <span class="text-sm text-muted">{[course.subject, course.schoolYear].filter(Boolean).join(" · ") || " "}</span>
    <span class="flex flex-wrap gap-1">
      <Badge severity="info" size="xs">{$t("courses.studentsCount", { count: active })}</Badge>
      {#if left}<Badge severity="secondary" size="xs">{$t("courses.leftCount", { count: left })}</Badge>{/if}
    </span>
    {#if note}<span class="text-xs text-muted">{note}</span>{/if}
  </a>
  {#if canGrade}
    <Button size="sm" variant="outlined" icon={faPen} href={newGradeHref(course.id)} class="self-start">{$t("gradebook.enterGrade")}</Button>
  {/if}
</Card>
