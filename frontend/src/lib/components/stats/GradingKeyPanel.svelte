<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import { onDestroy, untrack } from "svelte";
  import { cutoffsValid, getPresetCutoffs } from "#lib/analytics/gradingKey";
  import type { ExamRecord, GradingKeyConfig } from "#lib/db/schema";
  import { saveExamLayout } from "#lib/exam/saveExamLayout";
  import { t, translate } from "#lib/i18n";
  import GradingKeyEditor from "#lib/components/GradingKeyEditor.svelte";
  import { Card, SaveStatus } from "#lib/components/ui";
  import { createAutosave } from "#lib/utils/autosave";

  /** The exam's grading key next to the distribution it changes (issue #212): edits recompute the statistics live and save themselves (issue #228). */
  interface Props {
    exam: ExamRecord;
    /** Every edit, as a plain copy, so the page recomputes the statistics. */
    onPreview: (key: GradingKeyConfig) => void;
    onSaved: (exam: ExamRecord) => void;
  }

  let { exam, onPreview, onSaved }: Props = $props();

  const fallback = (): GradingKeyConfig => ({ preset: "linear_50", cutoffs: getPresetCutoffs("linear_50") });
  // Edit buffer: GradingKeyEditor replaces it on every edit.
  let edit: GradingKeyConfig = $state(fallback());
  let initial = $state("");

  function reset() {
    edit = structuredClone(exam.gradingKey ?? fallback());
    initial = JSON.stringify(edit);
  }

  let current = $derived(JSON.stringify(edit));
  let dirty = $derived(current !== initial);

  async function save() {
    // Taken at the start: an edit during the request schedules the next save.
    const gradingKey = $state.snapshot(edit) as GradingKeyConfig;
    const json = JSON.stringify(gradingKey);
    // An unordered or out-of-range key would grade wrongly: it waits until the editor's hint is resolved.
    if (json === initial) return;
    if (!cutoffsValid(gradingKey.cutoffs)) return "invalid" as const;
    // Only the key goes to the server; the local copy takes the server's whole record, never this page's older one (#465).
    const updated = await saveExamLayout(exam, { gradingKey });
    initial = json;
    onSaved(updated);
  }

  const autosave = createAutosave({ run: save, message: (err: unknown) => translate("exam.page.metadata.saveFailed", { message: errorText(err) }) });

  // Leaving the page still saves the last edit.
  onDestroy(() => autosave.dispose());

  let loadedFor = "";
  $effect.pre(() => {
    const id = exam.id;
    if (loadedFor !== id) {
      loadedFor = id;
      untrack(reset);
    }
  });

  $effect.pre(() => {
    const json = current;
    const d = dirty;
    untrack(() => {
      onPreview(JSON.parse(json));
      // Back at the stored key after an invalid one: the warning goes.
      if (d || $autosave.state === "invalid") autosave.schedule();
    });
  });
</script>

<Card>
  <div class="mb-3 flex flex-wrap items-center gap-2">
    <h2 class="m-0 text-lg font-semibold text-content">{$t("exam.overview.gradingKey")}</h2>
    <InfoTip text={$t("stats.gradingKey.intro")} />
    <SaveStatus status={$autosave} class="ml-auto" />
  </div>
  <GradingKeyEditor bind:gradingKey={edit} />
</Card>
