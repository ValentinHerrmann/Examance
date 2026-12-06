<script lang="ts">
  /** The home page's open tasks (issue #375): one link per thing waiting, with its count; nothing shown is nothing open. */
  import { faCircleCheck, faClock, faComments, faFileCircleCheck, faUserMinus, type IconDefinition, faPersonChalkboard, faCalendarDay, faCalendarWeek } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { Card, Icon, Spinner } from "#lib/components/ui";
  import type { HomeTask, HomeTaskKind } from "#lib/home/homeData";
  import HomeSection from "./HomeSection.svelte";

  let { tasks, loading = false }: { tasks: readonly HomeTask[]; loading?: boolean } = $props();

  const ICONS: Record<HomeTaskKind, IconDefinition> = { ungraded: faFileCircleCheck, objections: faComments, retention: faClock, former: faUserMinus, partlyGraded: faPersonChalkboard, today: faCalendarDay, week: faCalendarWeek };
</script>

<HomeSection title={$t("home.tasks.title")}>
  <Card class="p-0">
    <ul class="m-0 list-none divide-y divide-line p-0">
      {#each tasks as task (task.href + task.kind)}
        <li>
          <a href={task.href} class="flex min-h-11 items-center gap-3 px-4 py-2 text-content no-underline hover:bg-surface-inset">
            <Icon icon={ICONS[task.kind]} class="w-5 text-accent" />
            <span class="min-w-0 flex-1">
              <span class="block">{$t(`home.tasks.${task.kind}`, { count: task.count })}</span>
              {#if task.title}<span class="block truncate text-sm text-muted">{task.title}{task.date ? ` · ${$fmt.date(task.date)}` : ""}</span>{/if}
            </span>
          </a>
        </li>
      {/each}
      {#if loading}
        <li class="flex items-center gap-3 px-4 py-2 text-sm text-muted"><Spinner />{$t("home.tasks.loading")}</li>
      {:else if tasks.length === 0}
        <li class="flex items-center gap-3 px-4 py-2 text-sm text-muted"><Icon icon={faCircleCheck} class="w-5 text-success-fg" />{$t("home.tasks.none")}</li>
      {/if}
    </ul>
  </Card>
</HomeSection>
