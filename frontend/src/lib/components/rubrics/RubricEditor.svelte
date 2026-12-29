<script lang="ts">
  /** Edits one criterion sheet of the library (issue #387) on the whole screen, each section a table like the printed sheet (`RubricSectionTable`): name, marking mode, levels, grades, sections and rows. Saves itself (`createAutosave`); an invalid sheet is never written. Grade items keep their own snapshot, so edits never change grades given. */
  import { onDestroy, untrack } from "svelte";
  import { get } from "svelte/store";
  import { t, translate } from "#lib/i18n";
  import { askConfirm } from "#lib/stores/appDialogs";
  import { Button, Checkbox, Field, Modal, OptionTile, SaveStatus, TextInput, Textarea, actionIcons } from "#lib/components/ui";
  import type { RubricContent, RubricRow } from "#lib/db/schema";
  import { getCriterionSheet, updateCriterionSheet, type CriterionSheet } from "#lib/api/criterionSheets";
  import { DEFAULT_LEVELS, levelsOf, rubricMax, validateRubric } from "#lib/gradebook/rubrics";
  import { createAutosave } from "#lib/utils/autosave";
  import { parseDecimal } from "#lib/utils/parseDecimal";
  import RubricSectionTable from "./RubricSectionTable.svelte";

  interface Props {
    sheet: CriterionSheet;
    onSaved: (sheet: CriterionSheet) => void;
    onClose: () => void;
  }

  let { sheet, onSaved, onClose }: Props = $props();

  // Local edit buffer: deep state, passed on as a snapshot.
  const start = untrack(() => sheet);
  let name = $state(start.name);
  let content = $state<RubricContent>($state.snapshot(start.content));
  let levelsText = $state(levelsOf(start.content).join(", "));

  let problem = $derived(validateRubric(content));
  let nameMissing = $derived(!name.trim());

  // The sheet as last read or saved here: an edit from another tab or the agent since then is refused and the teacher chooses which version stays (#465).
  let savedAt = start.updatedAt;
  const autosave = createAutosave({
    run: async () => {
      if (validateRubric(content) || !name.trim()) return "invalid";
      const saved = await updateCriterionSheet(start.id, { name: name.trim(), content: $state.snapshot(content) }, savedAt);
      savedAt = saved.updatedAt;
      onSaved(saved);
      // The sheet keeps its last valid levels until the field can be read again.
      return levelsInvalid ? "invalid" : undefined;
    },
    conflict: {
      rebase: async () => {
        savedAt = (await getCriterionSheet(start.id)).updatedAt;
      },
      reload: async () => {
        const stored = await getCriterionSheet(start.id);
        name = stored.name;
        content = stored.content;
        levelsText = levelsOf(stored.content).join(", ");
        savedAt = stored.updatedAt;
        onSaved(stored);
      },
    },
  });
  const saveState = autosave;
  const changed = () => autosave.schedule();

  async function close() {
    // Autosave skips an invalid sheet, so closing would drop the edits since the last valid state (#467).
    if ((problem || nameMissing || levelsInvalid) && !(await askConfirm(translate("rubrics.editor.closeInvalid"), { severity: "danger" }))) return;
    await autosave.flushUnsaved();
    // A refused save (changed elsewhere, offline), or an edit made during it and still waiting, would otherwise vanish with the dialog.
    if ((get(autosave).state === "error" || autosave.busy) && !(await askConfirm(translate("rubrics.editor.closeUnsaved"), { severity: "danger" }))) return;
    onClose();
  }

  // Not flush(): a save with nothing new would ask about a conflict the teacher already left for later or chose to discard.
  onDestroy(() => autosave.dispose());

  /** Stored only when off: absent means the tags print. */
  function setShowTeamModes(on: boolean) {
    if (on) delete content.showTeamModes;
    else content.showTeamModes = false;
    changed();
  }

  function setMode(mode: RubricContent["mode"]) {
    content.mode = mode;
    content.levels = mode === "points" ? (parseLevels(levelsText) ?? [...DEFAULT_LEVELS]) : undefined;
    changed();
  }

  function parseLevels(text: string): number[] | null {
    const parts = text.split(/[,;\s]+/).filter(Boolean).map((p) => parseDecimal(p));
    return parts.length && parts.every((n): n is number => n !== null) ? parts : null;
  }

  let levelsInvalid = $derived(content.mode === "points" && !parseLevels(levelsText));

  function setLevels(text: string) {
    levelsText = text;
    const parsed = parseLevels(text);
    if (parsed) content.levels = parsed;
    changed();
  }

  const newId = () => crypto.randomUUID();
  const newRow = (kind: RubricRow["kind"]): RubricRow => ({ id: newId(), kind, title: kind === "criterion" ? $t("rubrics.defaults.row") : $t("rubrics.editor.comment") });

  function addGrade() {
    content.grades.push({ id: newId(), title: `${content.grades.length + 1}. ${$t("rubrics.defaults.grade")}`, sections: [{ id: newId(), title: $t("rubrics.defaults.section"), rows: [newRow("criterion")] }] });
    changed();
  }

  function move<T>(list: T[], i: number, by: -1 | 1) {
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    changed();
  }

</script>

<Modal open title={$t("rubrics.editor.title")} size="full" onClose={close} error={$saveState.state === "error" ? $saveState.error : ""}>
  {#snippet status()}<SaveStatus status={$saveState} />{/snippet}
  <div class="flex flex-col gap-4">
    <div class="grid grid-cols-1 gap-3 @3xl:grid-cols-[minmax(14rem,1fr)_auto_auto] @3xl:items-end">
      <Field label={$t("rubrics.editor.name")} required compact error={nameMissing ? $t("rubrics.editor.problems.emptyTitle") : undefined}>
        {#snippet children({ id })}<TextInput {id} bind:value={name} invalid={nameMissing} oninput={changed} />{/snippet}
      </Field>
      <fieldset class="m-0 flex flex-col gap-1 border-0 p-0">
        <legend class="mb-1 text-sm font-semibold">{$t("rubrics.editor.mode")}</legend>
        <div class="flex gap-2">
          <OptionTile dense name="rubric-mode" value="points" checked={content.mode === "points"} title={$t("rubrics.modePoints")} onToggle={() => setMode("points")} />
          <OptionTile dense name="rubric-mode" value="grades" checked={content.mode === "grades"} title={$t("rubrics.modeGrades")} onToggle={() => setMode("grades")} />
        </div>
      </fieldset>
      {#if content.mode === "points"}
        <Field label={$t("rubrics.editor.levels")} info={$t("rubrics.editor.levelsInfo")} compact error={levelsInvalid ? $t("rubrics.editor.levelsInvalid") : undefined} class="w-40">
          {#snippet children({ id })}<TextInput {id} value={levelsText} invalid={levelsInvalid} oninput={(e: Event) => setLevels((e.currentTarget as HTMLInputElement).value)} />{/snippet}
        </Field>
      {/if}
    </div>
    <p class="m-0 text-sm text-muted">{content.mode === "points" ? $t("rubrics.editor.modePointsText") : $t("rubrics.editor.modeGradesText")} {$t("rubrics.editor.teamModeHint")}</p>
    <Field label={$t("rubrics.editor.intro")} hint={$t("rubrics.editor.markdownHint")} compact>
      {#snippet children({ id })}<Textarea {id} rows={1} value={content.intro ?? ""} oninput={(e: Event) => { content.intro = (e.currentTarget as HTMLTextAreaElement).value || undefined; changed(); }} />{/snippet}
    </Field>
    <Checkbox class="text-sm" checked={content.showTeamModes !== false} label={$t("rubrics.editor.showTeamModes")} onChange={setShowTeamModes} />
    {#if problem}<p class="m-0 text-sm text-danger-fg" role="alert">{$t(`rubrics.editor.problems.${problem}`)}</p>{/if}

    {#each content.grades as grade, gi (grade.id)}
      <section class="flex flex-col gap-3">
        <div class="flex items-center gap-2 border-b border-line pb-1">
          <input class="min-w-0 flex-1 rounded-sm border border-transparent bg-transparent px-1.5 py-1 text-lg font-semibold text-content hover:border-line focus:border-primary focus:bg-highlight focus:outline-none" value={grade.title} aria-label={$t("rubrics.editor.gradeTitle")} oninput={(e) => { grade.title = (e.currentTarget as HTMLInputElement).value; changed(); }} />
          {#if content.mode === "points"}<span class="shrink-0 text-sm text-muted">{$t("rubrics.editor.maxPoints", { points: rubricMax(content, grade.id) })}</span>{/if}
          {#if content.grades.length > 1}
            <Button size="sm" variant="text" severity="danger" iconOnly icon={actionIcons.remove} ariaLabel={$t("rubrics.editor.removeGrade")} title={$t("rubrics.editor.removeGrade")} onClick={() => { content.grades.splice(gi, 1); changed(); }} />
          {/if}
        </div>
        {#each grade.sections as _section, si (grade.sections[si].id)}
          <RubricSectionTable
            bind:section={grade.sections[si]}
            mode={content.mode}
            levels={levelsOf(content)}
            first={si === 0}
            last={si === grade.sections.length - 1}
            removable={grade.sections.length > 1}
            {newRow}
            onChange={changed}
            onMove={(by) => move(grade.sections, si, by)}
            onRemove={() => { grade.sections.splice(si, 1); changed(); }}
          />
        {/each}
        <Button size="sm" variant="text" icon={actionIcons.add} class="self-start" onClick={() => { grade.sections.push({ id: newId(), title: $t("rubrics.defaults.section"), rows: [newRow("criterion")] }); changed(); }}>{$t("rubrics.editor.addSection")}</Button>
      </section>
    {/each}
    <Button variant="outlined" icon={actionIcons.add} class="self-start" onClick={addGrade}>{$t("rubrics.editor.addGrade")}</Button>
  </div>
</Modal>
