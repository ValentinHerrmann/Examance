<script lang="ts">
  /** Settings of a collected grade (issue #443): the item form and delete through the shared `ItemSettingsTab`, plus lesson times and the two absence rules, each saved at once with Undo. */
  import { t } from "#lib/i18n";
  import { Card } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { CollectedConfig, GradeEntryRecord, GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { TRASH_DAYS } from "#lib/trash/localTrash";
  import ItemSettingsTab from "#lib/components/gradebook/ItemSettingsTab.svelte";
  import LessonTimes from "./LessonTimes.svelte";
  import RuleChoice from "./RuleChoice.svelte";

  interface Props {
    courseTitle: string;
    scheme: GradingScheme;
    startYear?: number | null;
    item: GradeItemRecord;
    members: readonly CourseMember[];
    entries: readonly GradeEntryRecord[];
    keyOf: () => CryptoKey | null;
    readonly: boolean;
    onSaved: (item: GradeItemRecord, entries: GradeEntryRecord[]) => void;
    onConfig: (config: CollectedConfig, message: string) => Promise<boolean>;
    onDeleted: () => void;
  }

  let { courseTitle, scheme, startYear = null, item, members, entries, keyOf, readonly, onSaved, onConfig, onDeleted }: Props = $props();

  let config = $derived(item.collected!);
  const change = (next: Partial<CollectedConfig>, message: string) => void onConfig({ ...config, ...next }, message);
</script>

<ItemSettingsTab {courseTitle} {scheme} {startYear} items={[item]} {members} {entries} {keyOf} {onSaved} {onDeleted} deleteText={$t("collected.settings.delete")} deleteMessage={$t("collected.settings.deleteMessage", { days: TRASH_DAYS })}>
  <Card title={$t("collected.rules.heading")}>
    <div class="@container flex flex-col gap-5">
      <p class="m-0 text-sm text-muted">{$t("collected.rules.intro")}</p>
      <LessonTimes lessons={config.lessons} disabled={readonly} onChange={(lessons) => change({ lessons }, $t("collected.rules.lessons"))} />
      <RuleChoice name="quizDay" title={$t("collected.rules.quizDay")} action={config.rules.quizDay} disabled={readonly} onChange={(quizDay) => change({ rules: { ...config.rules, quizDay } }, $t("collected.rules.quizDay"))} />
      <RuleChoice name="lessonBefore" title={$t("collected.rules.lessonBefore")} action={config.rules.lessonBefore} disabled={readonly} onChange={(lessonBefore) => change({ rules: { ...config.rules, lessonBefore } }, $t("collected.rules.lessonBefore"))} />
    </div>
  </Card>
</ItemSettingsTab>
