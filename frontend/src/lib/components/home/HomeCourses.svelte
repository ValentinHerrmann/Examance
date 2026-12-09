<script lang="ts">
  /** The home page's courses (issue #375): the ones graded most recently first, each with its unfinished grade sets and "Enter grade". */
  import { faChalkboardUser } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, Card, Icon, Spinner } from "#lib/components/ui";
  import CourseCard from "#lib/components/courses/CourseCard.svelte";
  import type { HomeCourse } from "#lib/home/homeData";
  import { fmt } from "#lib/utils/format";
  import HomeSection from "./HomeSection.svelte";

  let { courses, total, loading = false }: { courses: readonly HomeCourse[]; total: number; loading?: boolean } = $props();
</script>

<HomeSection title={$t("home.courses.title")}>
  {#snippet actions()}
    {#if total > 0}<Button href="/courses" size="sm" variant="text">{$t("home.courses.all")}</Button>{/if}
  {/snippet}
  {#if loading}
    <Card class="flex items-center gap-3 text-sm text-muted"><Spinner />{$t("home.courses.loading")}</Card>
  {:else if courses.length === 0}
    <Card class="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
      <Icon icon={faChalkboardUser} class="text-2xl text-accent" />
      <p class="m-0 min-w-0 flex-1 text-sm text-muted">{$t("home.courses.empty")}</p>
      <Button href="/courses" variant="outlined">{$t("home.courses.create")}</Button>
    </Card>
  {:else}
    <div class="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {#each courses as c (c.course.id)}
        <CourseCard course={c.course} active={c.active} left={c.left} open={c.open} note={c.lastGrade ? $t("home.courses.lastGrade", { date: $fmt.date(c.lastGrade) }) : undefined} />
      {/each}
    </div>
  {/if}
</HomeSection>
