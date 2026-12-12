<script lang="ts">
  /** One section of a criterion sheet in the editor, laid out like the printed sheet (issue #387, `gradebook/rubricPdf.ts`): Kriterium | a column per level with its text | Faktor (points) or Kriterium | Beschreibung | Gewicht (grades), plus the group mode and a row menu. Edits the section in place; the editor autosaves. */
  import { faArrowDown, faArrowUp, faEllipsisVertical, faRightLeft, faStar, faTrophy, faUser, faUserPen, faUsers, type IconDefinition } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, Icon, Menu, MenuItem, actionIcons } from "#lib/components/ui";
  import type { RubricContent, RubricRow, RubricSection, RubricTeamMode } from "#lib/db/schema";
  import { DEFAULT_TEAM_MODE, RUBRIC_TEAM_MODES, rowMaxLevel } from "#lib/gradebook/rubrics";
  import { plainSheetText } from "#lib/gradebook/sheetMarkdown";
  import SheetMarkdown from "./SheetMarkdown.svelte";
  import { parseDecimal } from "#lib/utils/parseDecimal";

  interface Props {
    section: RubricSection;
    mode: RubricContent["mode"];
    levels: readonly number[];
    first: boolean;
    last: boolean;
    /** Whether the section may go (a grade keeps one). */
    removable: boolean;
    onChange: () => void;
    onMove: (by: -1 | 1) => void;
    onRemove: () => void;
    newRow: (kind: RubricRow["kind"]) => RubricRow;
    /** The paper view only (a presentation's snapshot): no menus, no adding. */
    readonly?: boolean;
    /** In the paper view: the weight (grades) or factor (points) stays editable for this use only (#437). */
    onWeight?: (row: RubricRow, value: number) => void;
    /** Rows whose weight or factor was set for this use, marked. */
    adjusted?: readonly string[];
  }

  let { section = $bindable(), mode, levels, first, last, removable, onChange, onMove, onRemove, newRow, readonly = false, onWeight = undefined, adjusted = [] }: Props = $props();

  const MODE_ICON: Record<RubricTeamMode, IconDefinition> = { common: faUsers, commonDeviation: faUserPen, individual: faUser };
  /** Cells look like the paper: no field chrome until focused. */
  const cell = "block w-full min-w-0 resize-none rounded-sm border border-transparent bg-transparent px-1.5 py-1 text-sm text-content placeholder:text-muted/70 hover:border-line focus:border-primary focus:bg-highlight focus:outline-none [field-sizing:content]";
  const points = $derived(mode === "points");
  /** An icon-only menu trigger that fits a narrow table column. */
  const iconMenu = (tone: string) => `inline-flex min-h-8 min-w-8 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent px-1 text-sm hover:bg-surface-inset pointer-coarse:min-h-11 pointer-coarse:min-w-11 ${tone}`;

  /** Grows a textarea with its text where `field-sizing` is not supported; re-fits when the text is set from outside (the *text* argument) and when the column's width changes. */
  function grow(node: HTMLTextAreaElement, _text?: string) {
    const fit = () => {
      node.style.height = "auto";
      node.style.height = `${node.scrollHeight}px`;
    };
    if (CSS.supports("field-sizing", "content")) return;
    fit();
    node.addEventListener("input", fit);
    const observer = typeof ResizeObserver === "undefined" ? undefined : new ResizeObserver(fit);
    observer?.observe(node);
    return {
      update: fit,
      destroy: () => {
        node.removeEventListener("input", fit);
        observer?.disconnect();
      },
    };
  }

  /** The weight cell's tooltip: marked as set for this use, else the factor's explanation. */
  function weightTitle(own: boolean): string | undefined {
    if (own) return $t("rubrics.editor.adjusted");
    return points ? $t("rubrics.editor.factorInfo") : undefined;
  }

  const valueOf = (e: Event) => (e.currentTarget as HTMLInputElement | HTMLTextAreaElement).value;

  function setNumber(row: RubricRow, field: "factor" | "weight", raw: string) {
    const n = parseDecimal(raw.replace("−", "-"));
    if (onWeight) {
      if (n !== null && (field === "factor" || n >= 0)) onWeight(row, n);
      return;
    }
    row[field] = n === null || n === 1 ? undefined : n;
    onChange();
  }

  function setLevelText(row: RubricRow, i: number, text: string) {
    const texts = [...(row.levelTexts ?? [])];
    while (texts.length < i) texts.push("");
    texts[i] = text;
    while (texts.length && !texts.at(-1)?.trim()) texts.pop();
    row.levelTexts = texts.length ? texts : undefined;
    onChange();
  }

  function moveRow(i: number, by: -1 | 1) {
    const j = i + by;
    if (j < 0 || j >= section.rows.length) return;
    [section.rows[i], section.rows[j]] = [section.rows[j], section.rows[i]];
    onChange();
  }

  function setMaxLevel(row: RubricRow, level: number | undefined) {
    row.maxLevel = level;
    onChange();
  }

  function setRowMode(row: RubricRow, m: RubricTeamMode) {
    row.teamMode = m === DEFAULT_TEAM_MODE ? undefined : m;
    onChange();
  }

  function setSectionMode(m: RubricTeamMode | undefined) {
    section.teamMode = m;
    onChange();
  }

  function toggleKind(row: RubricRow) {
    row.kind = row.kind === "criterion" ? "comment" : "criterion";
    row.scored = undefined;
    onChange();
  }

  const modeLabel = (m: RubricTeamMode) => $t(`rubrics.editor.teamModes.${m}`);
  const counts = (row: RubricRow) => row.kind === "criterion" || !!row.scored;
  /** Read-only cell text with the padding of a field. */
  const shown = "block px-1.5 py-1 text-sm text-content";
  /** Columns between Kriterium and Faktor: the levels, or the description in grades mode. */
  let middle = $derived(points ? levels.length : 1);
</script>

<div class="min-w-0 overflow-x-auto">
  <table class="w-full min-w-[44rem] table-fixed border-collapse text-sm @3xl:min-w-0">
    <colgroup>
      <col class={points ? "w-[22%]" : "w-[28%]"} />
      {#if points}{#each levels as level (level)}<col />{/each}{:else}<col />{/if}
      <col class="w-20" />
      <col class="w-11" />
      <col class="w-11" />
    </colgroup>
    <thead>
      <tr>
        <th colspan={middle + 4} class="border border-line bg-surface-inset p-1 text-start">
          <div class="flex items-center gap-1">
            {#if readonly}<SheetMarkdown inline text={section.title} class="{shown} min-w-0 flex-1 font-semibold" />{:else}<input class="{cell} font-semibold" value={section.title} aria-label={$t("rubrics.editor.sectionTitle")} oninput={(e) => { section.title = valueOf(e); onChange(); }} />{/if}
            {#if !readonly}
            <Menu label={section.teamMode ? `${$t("rubrics.editor.teamModeSection")}: ${modeLabel(section.teamMode)}` : `${$t("rubrics.editor.teamMode")}: ${$t("rubrics.editor.teamModeRows")}`} icon={section.teamMode ? MODE_ICON[section.teamMode] : faUsers} showLabel={false} chevron={false} align="end" triggerClass={iconMenu(section.teamMode ? "text-accent" : "text-muted")}>
              {#snippet children({ close })}
                <MenuItem checked={!section.teamMode} onSelect={() => { close(); setSectionMode(undefined); }}>{$t("rubrics.editor.teamModeRows")}</MenuItem>
                {#each RUBRIC_TEAM_MODES as m (m)}
                  <MenuItem icon={MODE_ICON[m]} checked={section.teamMode === m} onSelect={() => { close(); setSectionMode(m); }}>{$t("rubrics.editor.teamModeSection")}: {modeLabel(m)}</MenuItem>
                {/each}
              {/snippet}
            </Menu>
            <Menu label={$t("rubrics.editor.sectionActions")} icon={faEllipsisVertical} showLabel={false} chevron={false} align="end" triggerClass={iconMenu("text-muted")}>
              {#snippet children({ close })}
                <MenuItem icon={faArrowUp} disabled={first} onSelect={() => { close(); onMove(-1); }}>{$t("rubrics.editor.moveUp")}</MenuItem>
                <MenuItem icon={faArrowDown} disabled={last} onSelect={() => { close(); onMove(1); }}>{$t("rubrics.editor.moveDown")}</MenuItem>
                <MenuItem icon={actionIcons.remove} danger disabled={!removable} onSelect={() => { close(); onRemove(); }}>{$t("rubrics.editor.removeSection")}</MenuItem>
              {/snippet}
            </Menu>
            {/if}
          </div>
        </th>
      </tr>
      <tr class="text-xs text-muted">
        <th class="border border-line px-2 py-1 text-start font-semibold">{$t("rubrics.pdf.criterion")}</th>
        {#if points}
          {#each levels as level (level)}<th class="border border-line px-2 py-1 text-center font-semibold">{$t("rubrics.pdf.level", { level })}</th>{/each}
        {:else}
          <th class="border border-line px-2 py-1 text-start font-semibold">{$t("rubrics.pdf.description")}</th>
        {/if}
        <th class="border border-line px-1 py-1 text-center font-semibold">{points ? $t("rubrics.editor.factor") : $t("rubrics.editor.weight")}</th>
        <th class="border border-line px-1 py-1 text-center font-semibold" title={$t("rubrics.editor.teamModeHint")}><Icon icon={faUsers} label={$t("rubrics.editor.teamMode")} /></th>
        <th class="border border-line"><span class="sr-only">{$t("rubrics.editor.rowActions")}</span></th>
      </tr>
    </thead>
    <tbody>
      {#each section.rows as row, ri (row.id)}
        {@const isComment = row.kind === "comment"}
        {@const rowMode = section.teamMode ?? row.teamMode ?? DEFAULT_TEAM_MODE}
        {@const fullMarks = rowMaxLevel({ levels: [...levels] }, row)}
        {@const label = plainSheetText(row.title)}
        <tr class="align-top {isComment ? 'bg-surface-inset/50' : ''}">
          <td class="border border-line p-0.5">
            {#if readonly}
              <SheetMarkdown inline text={row.title} class="{shown} font-semibold" />
              {#if points && !isComment && row.description}<SheetMarkdown text={row.description} class="{shown} text-xs text-muted" />{/if}
            {:else}
              <input class="{cell} font-semibold" value={row.title} placeholder={$t("rubrics.editor.rowTitle")} aria-label={$t("rubrics.editor.rowTitle")} oninput={(e) => { row.title = valueOf(e); onChange(); }} />
              {#if points && !isComment}
                <textarea use:grow={row.description} rows="1" class="{cell} text-muted" value={row.description ?? ""} placeholder={$t("rubrics.editor.description")} aria-label={$t("rubrics.editor.description")} oninput={(e) => { row.description = valueOf(e) || undefined; onChange(); }}></textarea>
              {/if}
            {/if}
          </td>
          {#if points && !isComment}
            {#each levels as level, i (level)}
              <td class="border border-line p-0.5 {level > fullMarks && !row.levelTexts?.[i]?.trim() ? 'bg-surface-inset' : ''}">
                {#if level > fullMarks}<span class="block px-1.5 text-xs text-muted italic">{$t("rubrics.pdf.bonus")}</span>{/if}
                {#if readonly}
                  <SheetMarkdown text={row.levelTexts?.[i]} class={shown} />
                {:else}
                  <textarea use:grow={row.levelTexts?.[i]} rows="2" class={cell} value={row.levelTexts?.[i] ?? ""} placeholder={$t("rubrics.editor.levelText", { level })} aria-label="{label}: {$t('rubrics.editor.levelText', { level })}" oninput={(e) => setLevelText(row, i, valueOf(e))}></textarea>
                {/if}
              </td>
            {/each}
          {:else}
            <td colspan={middle} class="border border-line p-0.5">
              {#if readonly}
                <SheetMarkdown text={row.description} class={shown} />
              {:else}
                <textarea use:grow={row.description} rows="2" class={cell} value={row.description ?? ""} placeholder={isComment ? $t("rubrics.editor.commentText") : $t("rubrics.editor.description")} aria-label="{label}: {$t('rubrics.editor.description')}" oninput={(e) => { row.description = valueOf(e) || undefined; onChange(); }}></textarea>
              {/if}
            </td>
          {/if}
          <td class="border border-line p-0.5">
            {#if counts(row)}
              {@const value = points ? (row.factor ?? 1) : (row.weight ?? 1)}
              {@const own = adjusted.includes(row.id)}
              <input readonly={readonly && !onWeight} class="{cell} text-center tabular-nums {value < 0 ? 'text-danger-fg font-semibold' : ''} {own ? 'text-accent font-semibold underline decoration-dotted' : ''} {onWeight ? 'bg-surface-inset' : ''}" inputmode="decimal" value={String(value)} aria-label="{label}: {points ? $t('rubrics.editor.factor') : $t('rubrics.editor.weight')}" title={weightTitle(own)} onchange={(e) => setNumber(row, points ? "factor" : "weight", valueOf(e))} />
            {:else}
              <span class="block py-1 text-center text-muted">–</span>
            {/if}
          </td>
          <td class="border border-line p-0.5 text-center">
            {#if section.teamMode || readonly}
              <span class="inline-block py-1.5 text-muted" title={modeLabel(rowMode)}><Icon icon={MODE_ICON[rowMode]} label={modeLabel(rowMode)} /></span>
            {:else}
              <Menu label="{$t('rubrics.editor.teamMode')}: {modeLabel(rowMode)}" icon={MODE_ICON[rowMode]} showLabel={false} chevron={false} align="end" triggerClass={iconMenu(rowMode === DEFAULT_TEAM_MODE ? "text-muted" : "text-accent")}>
                {#snippet children({ close })}
                  {#each RUBRIC_TEAM_MODES as m (m)}
                    <MenuItem icon={MODE_ICON[m]} checked={rowMode === m} onSelect={() => { close(); setRowMode(row, m); }}>{modeLabel(m)}</MenuItem>
                  {/each}
                {/snippet}
              </Menu>
            {/if}
          </td>
          <td class="border border-line p-0.5 text-center">
            {#if !readonly}
            <Menu label={$t("rubrics.editor.rowActions")} icon={faEllipsisVertical} showLabel={false} chevron={false} align="end" triggerClass={iconMenu("text-muted")}>
              {#snippet children({ close })}
                <MenuItem icon={faArrowUp} disabled={ri === 0} onSelect={() => { close(); moveRow(ri, -1); }}>{$t("rubrics.editor.moveUp")}</MenuItem>
                <MenuItem icon={faArrowDown} disabled={ri === section.rows.length - 1} onSelect={() => { close(); moveRow(ri, 1); }}>{$t("rubrics.editor.moveDown")}</MenuItem>
                <MenuItem icon={faRightLeft} onSelect={() => { close(); toggleKind(row); }}>{isComment ? $t("rubrics.editor.toCriterion") : $t("rubrics.editor.toComment")}</MenuItem>
                {#if points && !isComment}
                  <MenuItem icon={faTrophy} checked={row.maxLevel === undefined} onSelect={() => { close(); setMaxLevel(row, undefined); }}>{$t("rubrics.editor.fullMarksAuto", { level: rowMaxLevel({ levels: [...levels] }, { ...row, maxLevel: undefined }) })}</MenuItem>
                  {#each levels as level (level)}
                    <MenuItem checked={row.maxLevel === level} onSelect={() => { close(); setMaxLevel(row, level); }}>{$t("rubrics.editor.fullMarksAt", { level })}</MenuItem>
                  {/each}
                {/if}
                {#if isComment}
                  <MenuItem icon={faStar} checked={!!row.scored} onSelect={() => { close(); row.scored = row.scored ? undefined : true; onChange(); }}>{$t("rubrics.editor.scored")}</MenuItem>
                {/if}
                <MenuItem icon={actionIcons.remove} danger onSelect={() => { close(); section.rows.splice(ri, 1); onChange(); }}>{$t("rubrics.editor.removeRow")}</MenuItem>
              {/snippet}
            </Menu>
            {/if}
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
  {#if !readonly}<div class="flex flex-wrap gap-2 pt-1">
    <Button size="sm" variant="text" icon={actionIcons.add} onClick={() => { section.rows.push(newRow("criterion")); onChange(); }}>{$t("rubrics.editor.addCriterion")}</Button>
    <Button size="sm" variant="text" icon={actionIcons.add} onClick={() => { section.rows.push(newRow("comment")); onChange(); }}>{$t("rubrics.editor.addComment")}</Button>
  </div>{/if}
</div>
