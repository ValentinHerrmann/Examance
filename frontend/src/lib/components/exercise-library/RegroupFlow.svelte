<script lang="ts">
  import type { ExerciseRecord } from "#lib/db/schema";
  import { errorMessage } from "#lib/utils/errorText";
  import { freeVariantKey, type ExerciseGroup } from "#lib/exercise-library/groupExercises";
  import { exerciseRepository } from "#lib/repositories/exerciseRepository";
  import { translate } from "#lib/i18n";
  import RegroupModal from "./RegroupModal.svelte";

  interface Props {
    /** All own groups: the move targets, and where the target's metadata is taken from. */
    groups: ExerciseGroup[];
    /** Reloads the library after the move. */
    onSaved: () => Promise<void> | void;
  }

  let { groups, onSaved }: Props = $props();

  let isOpen = $state(false);
  let error = $state("");
  let saving = $state(false);
  let regroupingExercise: ExerciseRecord | null = $state.raw(null);
  let targetGroupId: string = $state("");

  /** Opens the dialog to move `ex` into another group, or into a new one. */
  export function open(ex: ExerciseRecord) {
    error = "";
    regroupingExercise = ex;
    targetGroupId = "NEW";
    isOpen = true;
  }

  async function save() {
    const ex = regroupingExercise;
    if (!ex || saving) return;
    error = "";

    let groupId = targetGroupId;
    let { name, topicTag, grade, subject, variantKey } = ex;
    if (groupId === "NEW") {
      groupId = crypto.randomUUID();
    } else {
      const targetGroup = groups.find((g) => g.groupId === groupId);
      if (targetGroup) {
        ({ name, topicTag, grade, subject } = targetGroup);
        variantKey = freeVariantKey(variantKey, targetGroup);
      }
    }

    saving = true;
    try {
      // One PATCH moves the row; the library record is only replaced by the reload.
      await exerciseRepository.update(ex.id, {
        exercise_group_id: groupId,
        name,
        topic_tag: topicTag,
        grade: grade || null,
        subject: subject || null,
        variant_key: variantKey || null,
      });
      isOpen = false;
      regroupingExercise = null;
      await onSaved();
    } catch (err: unknown) {
      error = translate("exercises.page.regroupFailed", { message: errorMessage(err) });
    } finally {
      saving = false;
    }
  }
</script>

<RegroupModal
  {isOpen}
  {error}
  {regroupingExercise}
  bind:regroupTargetGroupId={targetGroupId}
  {groups}
  {saving}
  onSave={save}
  onClose={() => (isOpen = false)}
/>
