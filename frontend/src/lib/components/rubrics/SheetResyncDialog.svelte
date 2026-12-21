<script lang="ts">
  /** "Take the new version" of a copied criterion sheet (owner decision on #477): previews what the source changes, then takes exactly that source; a source changed since answers 409 and the preview is shown again. */
  import { onMount } from "svelte";
  import { t } from "#lib/i18n";
  import { Alert, Button, Modal, Spinner } from "#lib/components/ui";
  import RubricChangeList from "./RubricChangeList.svelte";
  import { getCriterionSheet, previewCriterionSheetResync, resyncCriterionSheet, type CriterionSheet, type CriterionSheetResyncPreview } from "#lib/api/criterionSheets";
  import { ApiError } from "#lib/api/client";
  import type { RubricContent } from "#lib/db/schema";
  import { diffRubric, type RubricChange } from "#lib/gradebook/rubricDiff";
  import { errorText } from "#lib/utils/errorText";

  interface Props {
    sheet: CriterionSheet;
    onDone: (sheet: CriterionSheet) => void;
    onClose: () => void;
  }

  let { sheet, onDone, onClose }: Props = $props();

  let preview = $state.raw<CriterionSheetResyncPreview | null>(null);
  let error = $state("");
  let notice = $state("");
  let busy = $state(false);

  // The copy as last loaded: reloaded after a 409, as it may have been edited elsewhere since.
  let current = $state.raw<RubricContent | null>(null);
  let base = $derived(current ?? sheet.content);
  let changes = $derived(preview ? diffRubric(base, preview.sourceContent) : []);
  // A source that differs in ways the list does not name (e.g. levels of a grades sheet) still changes the copy.
  let otherChanges = $derived(!!preview && changes.length === 0 && JSON.stringify(base) !== JSON.stringify(preview.sourceContent));
  const titleOf = (gradeId: string) =>
    preview?.sourceContent.grades.find((g) => g.id === gradeId)?.title ?? base.grades.find((g) => g.id === gradeId)?.title ?? "";
  // A library copy has no course columns: grade changes without the sheet-use wording.
  const labelOf = (change: RubricChange) =>
    change.kind === "gradeAdded" || change.kind === "gradeRemoved" ? $t(`rubrics.resyncPreview.${change.kind}`, { title: change.title }) : undefined;

  async function load() {
    error = "";
    try {
      preview = await previewCriterionSheetResync(sheet.id);
    } catch (err) {
      preview = null;
      error = errorText(err);
    }
  }

  async function apply() {
    if (!preview) return;
    busy = true;
    error = "";
    notice = "";
    try {
      onDone(await resyncCriterionSheet(sheet.id, { sourceFingerprint: preview.sourceFingerprint, force: preview.locallyModified }));
      onClose();
    } catch (err) {
      // The source or the copy changed since this preview: show the current one.
      if (err instanceof ApiError && err.status === 409) {
        if (err.code === "ERR_CRITERION_SHEET_SOURCE_CHANGED") notice = $t("rubrics.resyncPreview.sourceChanged");
        try {
          current = (await getCriterionSheet(sheet.id)).content;
        } catch {
          // Keep the last known copy: the preview still loads below.
        }
        await load();
      } else error = errorText(err);
    } finally {
      busy = false;
    }
  }

  onMount(load);
</script>

<Modal open={true} size="medium" title={$t("rubrics.resyncPreview.title")} onClose={() => !busy && onClose()} {error}>
  <div class="flex min-w-0 flex-col gap-3">
    {#if notice}<Alert severity="warning">{notice}</Alert>{/if}
    {#if !preview && !error}
      <div class="flex items-center gap-2 text-sm text-muted"><Spinner />{$t("rubrics.resyncPreview.loading")}</div>
    {:else if preview}
      {#if changes.length || otherChanges}
        <p class="m-0 text-sm text-muted">{$t("rubrics.resyncPreview.intro")}</p>
        {#if changes.length}<RubricChangeList {changes} {titleOf} {labelOf} />{:else}<p class="m-0 text-sm">{$t("rubrics.resyncPreview.otherChanges")}</p>{/if}
      {:else}
        <p class="m-0 text-sm text-muted">{$t("rubrics.resyncPreview.noChanges")}</p>
      {/if}
      {#if preview.locallyModified}<Alert severity="danger">{$t("rubrics.resyncPreview.locallyModified")}</Alert>{/if}
    {/if}
  </div>
  {#snippet footer()}
    <Button variant="outlined" severity="secondary" disabled={busy} onClick={onClose}>{$t("common.cancel")}</Button>
    <Button severity={preview?.locallyModified ? "danger" : "primary"} loading={busy} disabled={!preview} onClick={() => void apply()}>
      {preview?.locallyModified ? $t("rubrics.resyncPreview.confirmOverwrite") : $t("rubrics.resyncPreview.confirm")}
    </Button>
  {/snippet}
</Modal>
