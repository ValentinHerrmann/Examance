<script lang="ts">
  /** One row of a criterion sheet in the editor (issue #387): a criterion with level texts and factor (points) or weight (grades), or a comment row with an optional score. Edits the row in place; the editor autosaves. */
  import { faArrowDown, faArrowUp } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Badge, Button, Field, Select, Switch, TextInput, Textarea, actionIcons } from "#lib/components/ui";
  import type { RubricContent, RubricRow, RubricTeamMode } from "#lib/db/schema";
  import { DEFAULT_TEAM_MODE, RUBRIC_TEAM_MODES } from "#lib/gradebook/rubrics";
  import { parseDecimal } from "#lib/utils/parseDecimal";

  interface Props {
    row: RubricRow;
    mode: RubricContent["mode"];
    levels: readonly number[];
    /** The section's mode overrides the row's. */
    sectionMode: RubricTeamMode | undefined;
    first: boolean;
    last: boolean;
    onChange: () => void;
    onMove: (by: -1 | 1) => void;
    onRemove: () => void;
  }

  let { row = $bindable(), mode, levels, sectionMode, first, last, onChange, onMove, onRemove }: Props = $props();

  let isComment = $derived(row.kind === "comment");
  let counts = $derived(!isComment || !!row.scored);

  function setNumber(field: "factor" | "weight", raw: string) {
    const n = parseDecimal(raw.replace("−", "-"));
    row[field] = n === null || n === 1 ? undefined : n;
    onChange();
  }

  function setLevelText(i: number, text: string) {
    const texts = [...(row.levelTexts ?? [])];
    while (texts.length < i) texts.push("");
    texts[i] = text;
    while (texts.length && !texts.at(-1)?.trim()) texts.pop();
    row.levelTexts = texts.length ? texts : undefined;
    onChange();
  }
</script>

<div class="flex flex-col gap-2 rounded-md border border-line p-3">
  <div class="flex items-center gap-2">
    <Badge size="sm" severity={isComment ? "info" : "secondary"}>{isComment ? $t("rubrics.editor.comment") : $t("rubrics.editor.criterion")}</Badge>
    <TextInput bind:value={row.title} size="sm" class="min-w-0 flex-1" aria-label={$t("rubrics.editor.rowTitle")} placeholder={$t("rubrics.editor.rowTitle")} oninput={onChange} />
    <Button size="sm" variant="text" severity="secondary" iconOnly icon={faArrowUp} ariaLabel={$t("rubrics.editor.moveUp")} title={$t("rubrics.editor.moveUp")} disabled={first} onClick={() => onMove(-1)} />
    <Button size="sm" variant="text" severity="secondary" iconOnly icon={faArrowDown} ariaLabel={$t("rubrics.editor.moveDown")} title={$t("rubrics.editor.moveDown")} disabled={last} onClick={() => onMove(1)} />
    <Button size="sm" variant="text" severity="secondary" iconOnly icon={actionIcons.remove} ariaLabel={$t("rubrics.editor.removeRow")} title={$t("rubrics.editor.removeRow")} onClick={onRemove} />
  </div>
  <Textarea value={row.description ?? ""} rows={2} placeholder={$t("rubrics.editor.description")} aria-label={$t("rubrics.editor.description")} oninput={(e: Event) => { row.description = (e.currentTarget as HTMLTextAreaElement).value || undefined; onChange(); }} />
  {#if !isComment && mode === "points"}
    <div class="grid grid-cols-1 gap-2 @md:grid-cols-2 @xl:grid-cols-4">
      {#each levels as level, i (i)}
        <TextInput size="sm" value={row.levelTexts?.[i] ?? ""} placeholder={$t("rubrics.editor.levelText", { level })} aria-label={$t("rubrics.editor.levelText", { level })} oninput={(e: Event) => setLevelText(i, (e.currentTarget as HTMLInputElement).value)} />
      {/each}
    </div>
  {/if}
  <div class="flex flex-wrap items-end gap-3">
    {#if isComment}
      <Switch checked={!!row.scored} label={$t("rubrics.editor.scored")} onChange={(on: boolean) => { row.scored = on || undefined; onChange(); }} />
    {/if}
    {#if counts && mode === "points"}
      <Field label={$t("rubrics.editor.factor")} info={$t("rubrics.editor.factorInfo")} compact class="w-28">
        {#snippet children({ id })}<TextInput {id} size="sm" inputmode="decimal" value={String(row.factor ?? 1)} onchange={(e: Event) => setNumber("factor", (e.currentTarget as HTMLInputElement).value)} />{/snippet}
      </Field>
    {:else if counts}
      <Field label={$t("rubrics.editor.weight")} compact class="w-28">
        {#snippet children({ id })}<TextInput {id} size="sm" inputmode="decimal" value={String(row.weight ?? 1)} onchange={(e: Event) => setNumber("weight", (e.currentTarget as HTMLInputElement).value)} />{/snippet}
      </Field>
    {/if}
    <Field label={$t("rubrics.editor.teamMode")} compact class="min-w-48">
      {#snippet children({ id })}
        <Select {id} size="sm" value={sectionMode ?? row.teamMode ?? DEFAULT_TEAM_MODE} disabled={!!sectionMode} onchange={(e: Event) => { const v = (e.currentTarget as HTMLSelectElement).value as RubricTeamMode; row.teamMode = v === DEFAULT_TEAM_MODE ? undefined : v; onChange(); }}>
          {#each RUBRIC_TEAM_MODES as m (m)}<option value={m}>{$t(`rubrics.editor.teamModes.${m}`)}</option>{/each}
        </Select>
      {/snippet}
    </Field>
  </div>
</div>
