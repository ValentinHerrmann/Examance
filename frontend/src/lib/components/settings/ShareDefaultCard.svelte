<script lang="ts">
  import { useTopicPanel } from "#lib/settings/topicPanel.svelte";
  import { t, translate } from "#lib/i18n";
  import { apiErrorMessage } from "#lib/api/client";
  import { setShareDefault } from "#lib/api/exerciseSharing";
  import { setShareNewExamsDefault } from "#lib/api/examSharing";
  import { capabilitiesStore, featuresStore, markShareDefault } from "#lib/stores/capabilities";
  import { sessionStore } from "#lib/stores/session";
  import { Alert, Button, Card, Checkbox, OptionTile } from "#lib/components/ui";

  /** The remembered answer to the share question after saving an exercise (issue #263) or creating an exam (issue #251): ask, always share, never. "Always" is standing consent, so it needs the same tick as the share dialog. */
  interface Props {
    kind?: "exercise" | "exam";
  }

  let { kind = "exercise" }: Props = $props();

  type Choice = "ask" | "always" | "never";
  const CHOICES: Choice[] = ["ask", "always", "never"];

  let exam = $derived(kind === "exam");
  let stored = $derived(exam ? $capabilitiesStore?.shareNewExams : $capabilitiesStore?.shareNewExercises);
  const STORED_CHOICE = new Map<boolean | null | undefined, Choice>([[true, "always"], [false, "never"]]);
  let current = $derived<Choice>(STORED_CHOICE.get(stored) ?? "ask");
  let ns = $derived<"settings.shareExamDefault" | "settings.shareDefault">(exam ? "settings.shareExamDefault" : "settings.shareDefault");
  let pendingAlways = $state(false);
  let confirmed = $state(false);
  let busy = $state(false);
  let error = $state("");
  // An "always" that was never confirmed is not a choice: leaving the topic drops it.
  useTopicPanel({
    unsaved: () => !!error,
    onLeave: () => {
      error = "";
      pendingAlways = false;
      confirmed = false;
    },
  });

  async function save(choice: Choice) {
    busy = true;
    error = "";
    const value = choice === "always" ? true : choice === "never" ? false : null;
    try {
      await (exam ? setShareNewExamsDefault(value) : setShareDefault(value));
      markShareDefault(value, kind);
      pendingAlways = false;
    } catch (err) {
      error = apiErrorMessage(err, translate(exam ? "settings.shareExamDefault.failed" : "settings.shareDefault.failed"));
    } finally {
      busy = false;
    }
  }

  function pick(choice: Choice) {
    if (choice === "always") {
      // Consent first: the tile stays unselected until the tick is set and confirmed.
      pendingAlways = true;
      confirmed = false;
      return;
    }
    void save(choice);
  }
</script>

{#if $featuresStore.exercise_sharing === true}
  <div id={exam ? "share-exam-default" : "share-default"} class="scroll-mt-16 lg:scroll-mt-4">
    <Card>
      <h2 class="m-0 mb-1 text-lg font-semibold text-content">{$t(`${ns}.heading`)}</h2>
      <p class="mt-0 mb-4 text-sm text-muted">{$t(`${ns}.description`)}</p>
      <div class="flex flex-col gap-3">
        {#each CHOICES as choice (choice)}
          <OptionTile
            name={exam ? "shareExamDefault" : "shareDefault"}
            value={choice}
            checked={pendingAlways ? choice === "always" : current === choice}
            disabled={busy}
            title={$t(`${ns}.${choice}`)}
            text={$t(`${ns}.${choice}Hint`)}
            onchange={choice === "always" ? () => pick(choice) : undefined}
            onRequest={choice === "always" ? undefined : () => pick(choice)}
          />
        {/each}
      </div>
      {#if pendingAlways}
        <div class="mt-4 flex flex-col gap-3">
          <Alert severity="warning">{$t(exam ? "examSharing.shareModal.email" : "exercises.sharing.shareModal.email", { email: $sessionStore.email ?? "" })}</Alert>
          <Checkbox bind:checked={confirmed} label={$t(`${ns}.alwaysConfirm`)} />
          <div class="flex flex-wrap justify-end gap-2">
            <Button variant="outlined" severity="secondary" size="sm" disabled={busy} onClick={() => (pendingAlways = false)}>{$t("common.cancel")}</Button>
            <Button size="sm" loading={busy} disabled={!confirmed} onClick={() => save("always")}>{$t(`${ns}.alwaysSubmit`)}</Button>
          </div>
        </div>
      {/if}
      {#if error}
        <Alert severity="danger" class="mt-3">{error}</Alert>
      {/if}
    </Card>
  </div>
{/if}
