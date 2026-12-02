<script lang="ts">
  /** One course on the Courses page (issue #374): name, subject and school year, and how many students are in it or left. */
  import { t } from "#lib/i18n";
  import { Badge, Card } from "#lib/components/ui";
  import type { CourseRecord } from "#lib/db/schema";
  import { courseHref } from "#lib/utils/links";

  interface Props {
    course: CourseRecord;
    active: number;
    left: number;
  }

  let { course, active, left }: Props = $props();
</script>

<a href={courseHref(course.id)} class="block rounded-xl no-underline focus-visible:outline-2">
  <Card class="h-full transition-colors hover:border-line-hover">
    <div class="flex min-w-0 flex-col gap-1">
      <span class="truncate text-base font-semibold text-content">{course.title}</span>
      <span class="text-sm text-muted">{[course.subject, course.schoolYear].filter(Boolean).join(" · ") || "\u00a0"}</span>
      <div class="flex flex-wrap gap-1">
        <Badge severity="info" size="xs">{$t("courses.studentsCount", { count: active })}</Badge>
        {#if left}<Badge severity="secondary" size="xs">{$t("courses.leftCount", { count: left })}</Badge>{/if}
      </div>
    </div>
  </Card>
</a>
