<script lang="ts">
  /** When the Courses page suggests deleting students without a running course (issue #374); saves itself, empty means 24 months. */
  import { useTopicPanel } from "#lib/settings/topicPanel.svelte";
  import { onDestroy, untrack } from "svelte";
  import { t, translate } from "#lib/i18n";
  import { capabilitiesStore, saveRosterReminder } from "#lib/stores/capabilities";
  import { Card, Field, SaveStatus, TextInput } from "#lib/components/ui";
  import { createAutosave } from "#lib/utils/autosave";

  let value = $state(untrack(() => String($capabilitiesStore?.rosterReminderMonths ?? "")));
  let months = $derived(value.trim() === "" ? null : Number(value.trim()));
  let invalid = $derived(months !== null && (!Number.isInteger(months) || months < 1 || months > 240));

  const autosave = createAutosave({
    run: async () => {
      if (invalid) return "invalid";
      await saveRosterReminder(months);
    },
    message: () => translate("courses.form.failed"),
  });
  onDestroy(() => autosave.dispose());
  useTopicPanel({ unsaved: () => ["error", "invalid"].includes($autosave.state) });
</script>

{#if $capabilitiesStore}
  <div id="roster-reminder" class="scroll-mt-16 lg:scroll-mt-4">
    <Card>
      <div class="mb-4 flex items-center justify-between gap-2">
        <h2 class="m-0 text-lg font-semibold text-content">{$t("courses.settings.reminderLabel")}</h2>
        <SaveStatus status={$autosave} />
      </div>
      <Field label={$t("courses.settings.months")} hint={$t("courses.settings.reminderHint")}>
        {#snippet children({ id })}
          <TextInput {id} class="max-w-32" inputmode="numeric" placeholder="24" bind:value {invalid} oninput={() => autosave.schedule()} />
        {/snippet}
      </Field>
    </Card>
  </div>
{/if}
