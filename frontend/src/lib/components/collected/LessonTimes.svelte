<script lang="ts">
  /** The course's lesson days and periods for a collected grade (issue #443): they give each part's lesson before, and decide whether a partial-day absence hit the course. */
  import { t } from "#lib/i18n";
  import { Checkbox, TextInput } from "#lib/components/ui";
  import type { CollectedLessons } from "#lib/db/schema";
  import { formatPeriods, parsePeriods } from "#lib/gradebook/collected";

  interface Props {
    lessons: readonly CollectedLessons[];
    disabled?: boolean;
    onChange: (lessons: CollectedLessons[]) => void;
  }

  let { lessons, disabled = false, onChange }: Props = $props();

  const WEEKDAYS = [1, 2, 3, 4, 5, 6] as const;
  const lessonOn = (day: number) => lessons.find((l) => l.weekday === day);

  function toggle(day: number, on: boolean) {
    const rest = lessons.filter((l) => l.weekday !== day);
    onChange(on ? [...rest, { weekday: day, periods: [] }].sort((a, b) => a.weekday - b.weekday) : rest);
  }

  function setPeriods(day: number, text: string) {
    const periods = parsePeriods(text);
    if (periods.join() === lessonOn(day)?.periods.join()) return;
    onChange(lessons.map((l) => (l.weekday === day ? { ...l, periods } : l)));
  }
  const periodsLabel = (day: number) => [$t("collected.rules.periods"), $t(`collected.rules.weekdays.${String(day) as "1"}`)].join(" ");
</script>

<section class="flex min-w-0 flex-col gap-2">
  <h3 class="m-0 text-base font-semibold">{$t("collected.rules.lessons")}</h3>
  <p class="m-0 text-sm text-muted">{$t("collected.rules.lessonsHint")}</p>
  <div class="grid grid-cols-2 gap-2 @md:grid-cols-3 @xl:grid-cols-6">
    {#each WEEKDAYS as day (day)}
      {@const lesson = lessonOn(day)}
      <div class="flex min-w-0 flex-col gap-1 rounded-md border border-line p-2">
        <Checkbox checked={!!lesson} label={$t(`collected.rules.weekdays.${day}`)} {disabled} onChange={(on) => toggle(day, on)} />
        {#if lesson}
          {#key lesson.periods.join()}
            <TextInput size="sm" value={formatPeriods(lesson.periods)} placeholder={$t("collected.rules.periodsPlaceholder")} aria-label={periodsLabel(day)} {disabled} onchange={(e: Event) => setPeriods(day, (e.currentTarget as HTMLInputElement).value)} />
          {/key}
        {/if}
      </div>
    {/each}
  </div>
</section>
