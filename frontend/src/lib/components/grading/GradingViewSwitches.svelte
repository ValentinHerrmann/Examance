<script lang="ts">
  import { gradingStore } from "#lib/grading/gradingStore";
  import { t } from "#lib/i18n";
  import { Switch } from "#lib/components/ui";

  /** The grading view's settings beside the parts switch (issue #237): Focus (back on with every student) and the sample solution (remembered per browser). */
  let { pass = false }: { pass?: boolean } = $props();
</script>

<Switch class="text-xs" checked={$gradingStore.focusDimming} label={$t("grading.toolbar.focus")} title={pass ? $t("grading.pass.cropTitle") : $t("grading.toolbar.focusTitle")} onChange={(on) => gradingStore.setFocusDimming(on)} />
<Switch class="text-xs" checked={$gradingStore.solutionShown} label={$t("grading.toolbar.solution")} title={$t("grading.toolbar.solutionTitle")} onChange={(on) => gradingStore.setSolutionShown(on)} />
