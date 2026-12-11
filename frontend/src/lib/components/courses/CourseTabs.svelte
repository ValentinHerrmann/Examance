<script lang="ts">
  /** A course's route tabs (issues #374, #375, #389, #219): grades, criterion sheets, participation and seating plan as their app modules allow, then the class list; the page's buttons on the same row. */
  import type { Snippet } from "svelte";
  import { faChair, faChartColumn, faClipboardList, faHand, faUsers, type IconDefinition } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Tabs } from "#lib/components/ui";
  import { courseTabsShown, moduleOn } from "#lib/modules/modules";
  import { courseGradesHref, courseHref, courseParticipationHref, courseSeatingHref, courseSheetsHref, type CourseTab } from "#lib/utils/links";

  /** `actions` sit right of the tabs, so the page needs no extra row for its buttons. */
  let { courseId, active, actions = undefined }: { courseId: string; active: CourseTab; actions?: Snippet } = $props();

  const TABS: Record<CourseTab, { href: (id: string) => string; icon: IconDefinition }> = {
    grades: { href: courseGradesHref, icon: faChartColumn },
    sheets: { href: (id) => courseSheetsHref(id), icon: faClipboardList },
    participation: { href: (id) => courseParticipationHref(id), icon: faHand },
    seating: { href: courseSeatingHref, icon: faChair },
    students: { href: courseHref, icon: faUsers },
  };
</script>

<div class="mb-2 flex flex-wrap items-end gap-x-4 gap-y-2 xl:mb-3">
  <Tabs
    compact
    class="min-w-0 flex-1"
    label={$t("gradebook.tabs.label")}
    value={active}
    items={courseTabsShown($moduleOn).map((id) => ({ id, label: $t(`gradebook.tabs.${id}`), href: TABS[id].href(courseId), icon: TABS[id].icon }))}
  />
  {#if actions}<div class="flex flex-wrap items-center gap-2 pb-1">{@render actions()}</div>{/if}
</div>
