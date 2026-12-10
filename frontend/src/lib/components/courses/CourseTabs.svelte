<script lang="ts">
  /** A course's route tabs (issues #374, #375, #389): the gradebook first, then participation, then the class list (the first two only with their app modules, issue #219); the page's buttons on the same row. */
  import type { Snippet } from "svelte";
  import { faChartColumn, faHand, faUsers } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Tabs } from "#lib/components/ui";
  import { moduleOn } from "#lib/modules/modules";
  import { courseGradesHref, courseHref, courseParticipationHref } from "#lib/utils/links";

  /** `actions` sit right of the tabs, so the page needs no extra row for its buttons. */
  let { courseId, active, actions = undefined }: { courseId: string; active: "students" | "grades" | "participation"; actions?: Snippet } = $props();
</script>

<div class="mb-2 flex flex-wrap items-end gap-x-4 gap-y-2 xl:mb-3">
  <Tabs
    compact
    class="min-w-0 flex-1"
    label={$t("gradebook.tabs.label")}
    value={active}
    items={[
      ...($moduleOn("gradebook") ? [{ id: "grades", label: $t("gradebook.tabs.grades"), href: courseGradesHref(courseId), icon: faChartColumn }] : []),
      ...($moduleOn("participation") ? [{ id: "participation", label: $t("gradebook.tabs.participation"), href: courseParticipationHref(courseId), icon: faHand }] : []),
      { id: "students", label: $t("gradebook.tabs.students"), href: courseHref(courseId), icon: faUsers },
    ]}
  />
  {#if actions}<div class="flex flex-wrap items-center gap-2 pb-1">{@render actions()}</div>{/if}
</div>
