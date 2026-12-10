<script lang="ts">
  /** One course on the Courses page and the home page (issues #374, #375): name, subject and school year, how many students are in it or left, this term's unfinished grade sets to continue, and a new grade. */
  import { faChevronRight, faPen } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Badge, Button, Card, Icon } from "#lib/components/ui";
  import type { CourseRecord } from "#lib/db/schema";
  import { courseYearsText } from "#lib/courses/rollover";
  import type { OpenSet } from "#lib/gradebook/openSets";
  import { fmt } from "#lib/utils/format";
  import { courseTabsShown, moduleOn } from "#lib/modules/modules";
  import { courseGradesHref, courseStartHref, newGradeHref } from "#lib/utils/links";

  interface Props {
    course: CourseRecord;
    active: number;
    left: number;
    /** A line under the counts, e.g. the last grade's date. */
    note?: string;
    /** Unfinished grade sets of today's term, newest first. */
    open?: readonly OpenSet[];
  }

  /** The card lists this many; the rest are behind "Show all", which opens the gradebook. */
  const SHOWN = 3;

  let { course, active, left, note, open = [] }: Props = $props();
  /** Each open set's app module (issue #219): plain grades live in the gradebook. */
  const SET_MODULES = { plain: "gradebook", sheet: "criterion_sheets", participation: "participation" } as const;
  let canGrade = $derived(active > 0 && !course.archivedAt && $moduleOn("gradebook"));
  let listed = $derived(active > 0 && !course.archivedAt ? open.filter((set) => $moduleOn(SET_MODULES[set.kind])) : []);
  let shown = $derived(listed.slice(0, SHOWN));
</script>

<Card class="flex h-full flex-col gap-2 transition-colors hover:border-line-hover">
  <a href={courseStartHref(course.id, active, courseTabsShown($moduleOn)[0])} class="flex min-w-0 flex-1 flex-col gap-1 rounded-md no-underline focus-visible:outline-2">
    <span class="truncate text-base font-semibold text-content">{course.title}</span>
    <span class="text-sm text-muted">{[course.subject, courseYearsText(course)].filter(Boolean).join(" · ") || " "}</span>
    <span class="flex flex-wrap gap-1">
      <Badge severity="info" size="xs">{$t("courses.studentsCount", { count: active })}</Badge>
      {#if left}<Badge severity="secondary" size="xs">{$t("courses.leftCount", { count: left })}</Badge>{/if}
    </span>
    {#if note}<span class="text-xs text-muted">{note}</span>{/if}
  </a>
  {#if shown.length}
    <ul class="m-0 flex list-none flex-col p-0" aria-label={$t("gradebook.openSets.label")}>
      {#each shown as set (set.key)}
        <li>
          <a href={set.href} class="flex min-h-9 items-center gap-2 rounded-md px-1 text-sm text-content no-underline hover:bg-surface-inset focus-visible:outline-2 pointer-coarse:min-h-11">
            <span class="min-w-0 flex-1 truncate">{set.title || $t(`gradebook.types.${set.type ?? "other"}`)}{#if set.date}<span class="text-muted"> · {$fmt.date(set.date)}</span>{/if}</span>
            <span class="shrink-0 text-xs text-muted">{$t("gradebook.openSets.graded", { done: set.graded, total: set.total })}</span>
            <Icon icon={faChevronRight} class="shrink-0 text-xs text-muted" />
          </a>
        </li>
      {/each}
    </ul>
    {#if listed.length > SHOWN && canGrade}
      <a href={courseGradesHref(course.id)} class="link self-start text-sm">{$t("gradebook.openSets.showAll", { count: listed.length })}</a>
    {/if}
  {/if}
  {#if canGrade}
    <Button size="sm" variant="outlined" icon={faPen} href={newGradeHref(course.id)} class="self-start">{shown.length ? $t("gradebook.newGrade.title") : $t("gradebook.enterGrade")}</Button>
  {/if}
</Card>
