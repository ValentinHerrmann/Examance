<script lang="ts">
  /** A course's route tabs (issues #374, #375): the gradebook first, then the class list. */
  import { faChartColumn, faUsers } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Tabs } from "#lib/components/ui";
  import { courseGradesHref, courseHref } from "#lib/utils/links";

  let { courseId, active }: { courseId: string; active: "students" | "grades" } = $props();
</script>

<Tabs
  compact
  class="mb-4"
  label={$t("gradebook.tabs.label")}
  value={active}
  items={[
    { id: "grades", label: $t("gradebook.tabs.grades"), href: courseGradesHref(courseId), icon: faChartColumn },
    { id: "students", label: $t("gradebook.tabs.students"), href: courseHref(courseId), icon: faUsers },
  ]}
/>
