<script lang="ts">
  /** Edits one criterion sheet of the library (issue #387): name, marking mode, levels, grades, sections and rows. Saves itself (`createAutosave`); an invalid sheet is never written. Grade items keep their own snapshot, so edits never change grades given. */
  import { onDestroy, untrack } from "svelte";
  import { t } from "#lib/i18n";
  import { Button, Field, Modal, OptionTile, SaveStatus, Select, TextInput, Textarea, actionIcons } from "#lib/components/ui";
  import type { RubricContent, RubricRow, RubricTeamMode } from "#lib/db/schema";
  import { updateCriterionSheet, type CriterionSheet } from "#lib/api/criterionSheets";
  import { DEFAULT_LEVELS, RUBRIC_TEAM_MODES, levelsOf, rubricMax, validateRubric } from "#lib/gradebook/rubrics";
  import { createAutosave } from "#lib/utils/autosave";
  import { parseDecimal } from "#lib/utils/parseDecimal";
  import RubricRowEditor from "./RubricRowEditor.svelte";

  interface Props {
    sheet: CriterionSheet;
    onSaved: (sheet: CriterionSheet) => void;
    onClose: () => void;
  }

  let { sheet, onSaved, onClose }: Props = $props();

  // Local edit buffer: deep state, passed on as a snapshot.
  const start = untrack(() => sheet);
  let name = $state(start.name);
  let content = $state<RubricContent>(structuredClone(start.content));
  let levelsText = $state(levelsOf(start.content).join(", "));

  let problem = $derived(validateRubric(content));
  let nameMissing = $derived(!name.trim());

  const autosave = createAutosave({
    run: async () => {
      if (validateRubric(content) || !name.trim()) return;
      onSaved(await updateCriterionSheet(start.id, { name: name.trim(), content: $state.snapshot(content) }));
    },
  });
  const saveState = autosave;
  const changed = () => autosave.schedule();

  async function close() {
    await autosave.flush();
    onClose();
  }

  onDestroy(() => void autosave.flush());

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
    if (parsed) {
      content.levels = parsed;
      changed();
    }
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

  function setSectionMode(gi: number, si: number, value: string) {
    content.grades[gi].sections[si].teamMode = value ? (value as RubricTeamMode) : undefined;
    changed();
  }
</script>

<Modal open title={$t("rubrics.editor.title")} size="large" tall onClose={close} error={$saveState.state === "error" ? $saveState.error : ""}>
  {#snippet status()}<SaveStatus status={$saveState} />{/snippet}
  <div class="flex flex-col gap-4">
    <Field label={$t("rubrics.editor.name")} required error={nameMissing ? $t("rubrics.editor.problems.emptyTitle") : undefined}>
      {#snippet children({ id })}<TextInput {id} bind:value={name} invalid={nameMissing} oninput={changed} />{/snippet}
    </Field>
    <fieldset class="m-0 flex flex-col gap-2 border-0 p-0">
      <legend class="mb-1 text-sm font-semibold">{$t("rubrics.editor.mode")}</legend>
      <div class="grid grid-cols-1 gap-2 @md:grid-cols-2">
        <OptionTile name="rubric-mode" value="points" checked={content.mode === "points"} title={$t("rubrics.modePoints")} text={$t("rubrics.editor.modePointsText")} onToggle={() => setMode("points")} />
        <OptionTile name="rubric-mode" value="grades" checked={content.mode === "grades"} title={$t("rubrics.modeGrades")} text={$t("rubrics.editor.modeGradesText")} onToggle={() => setMode("grades")} />
      </div>
    </fieldset>
    {#if content.mode === "points"}
      <Field label={$t("rubrics.editor.levels")} info={$t("rubrics.editor.levelsInfo")} error={levelsInvalid ? $t("rubrics.editor.levelsInvalid") : undefined} class="max-w-narrow">
        {#snippet children({ id })}<TextInput {id} value={levelsText} invalid={levelsInvalid} oninput={(e: Event) => setLevels((e.currentTarget as HTMLInputElement).value)} />{/snippet}
      </Field>
    {/if}
    <Field label={$t("rubrics.editor.intro")}>
      {#snippet children({ id })}<Textarea {id} rows={2} value={content.intro ?? ""} oninput={(e: Event) => { content.intro = (e.currentTarget as HTMLTextAreaElement).value || undefined; changed(); }} />{/snippet}
    </Field>
    {#if problem}<p class="m-0 text-sm text-danger-fg" role="alert">{$t(`rubrics.editor.problems.${problem}`)}</p>{/if}

    {#each content.grades as grade, gi (grade.id)}
      <section class="flex flex-col gap-3 rounded-xl border border-line p-3">
        <div class="flex items-center gap-2">
          <TextInput bind:value={grade.title} class="min-w-0 flex-1 font-semibold" aria-label={$t("rubrics.editor.gradeTitle")} oninput={changed} />
          {#if content.mode === "points"}<span class="text-sm text-muted">{$t("rubrics.editor.maxPoints", { points: rubricMax(content, grade.id) })}</span>{/if}
          {#if content.grades.length > 1}
            <Button size="sm" variant="text" severity="danger" iconOnly icon={actionIcons.remove} ariaLabel={$t("rubrics.editor.removeGrade")} title={$t("rubrics.editor.removeGrade")} onClick={() => { content.grades.splice(gi, 1); changed(); }} />
          {/if}
        </div>
        {#each grade.sections as section, si (section.id)}
          <div class="flex flex-col gap-2 border-s-2 border-line ps-3">
            <div class="flex flex-wrap items-center gap-2">
              <TextInput bind:value={section.title} size="sm" class="min-w-0 flex-1" aria-label={$t("rubrics.editor.sectionTitle")} oninput={changed} />
              <Select size="sm" value={section.teamMode ?? ""} aria-label={$t("rubrics.editor.teamMode")} title={$t("rubrics.editor.teamModeHint")} onchange={(e: Event) => setSectionMode(gi, si, (e.currentTarget as HTMLSelectElement).value)}>
                <option value="">{$t("rubrics.editor.teamModeRows")}</option>
                {#each RUBRIC_TEAM_MODES as m (m)}<option value={m}>{$t("rubrics.editor.teamModeSection")}: {$t(`rubrics.editor.teamModes.${m}`)}</option>{/each}
              </Select>
              <Button size="sm" variant="text" severity="secondary" iconOnly icon={actionIcons.remove} ariaLabel={$t("rubrics.editor.removeSection")} title={$t("rubrics.editor.removeSection")} disabled={grade.sections.length === 1} onClick={() => { grade.sections.splice(si, 1); changed(); }} />
            </div>
            {#each section.rows as _row, ri (section.rows[ri].id)}
              <RubricRowEditor
                bind:row={section.rows[ri]}
                mode={content.mode}
                levels={levelsOf(content)}
                sectionMode={section.teamMode}
                first={ri === 0}
                last={ri === section.rows.length - 1}
                onChange={changed}
                onMove={(by) => move(section.rows, ri, by)}
                onRemove={() => { section.rows.splice(ri, 1); changed(); }}
              />
            {/each}
            <div class="flex flex-wrap gap-2">
              <Button size="sm" variant="text" icon={actionIcons.add} onClick={() => { section.rows.push(newRow("criterion")); changed(); }}>{$t("rubrics.editor.addCriterion")}</Button>
              <Button size="sm" variant="text" icon={actionIcons.add} onClick={() => { section.rows.push(newRow("comment")); changed(); }}>{$t("rubrics.editor.addComment")}</Button>
            </div>
          </div>
        {/each}
        <Button size="sm" variant="text" icon={actionIcons.add} class="self-start" onClick={() => { grade.sections.push({ id: newId(), title: $t("rubrics.defaults.section"), rows: [newRow("criterion")] }); changed(); }}>{$t("rubrics.editor.addSection")}</Button>
      </section>
    {/each}
    <Button variant="outlined" icon={actionIcons.add} class="self-start" onClick={addGrade}>{$t("rubrics.editor.addGrade")}</Button>
    <p class="m-0 text-sm text-muted">{$t("rubrics.editor.teamModeHint")}</p>
  </div>
</Modal>
