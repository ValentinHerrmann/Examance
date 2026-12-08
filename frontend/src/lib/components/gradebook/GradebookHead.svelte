<script lang="ts">
  /** The grade table's two header rows (docs/dev/gradebook.md "Visualisation"): terms over the year's grade columns (a dashed edge where a term starts), then each term's averages block (category averages, term average, report grade) and the year average. Item headers open their details or the pen; every value column sorts. */
  import { t } from "#lib/i18n";
  import { faArrowRight, faCircleInfo } from "@fortawesome/free-solid-svg-icons";
  import { Button, Icon, actionIcons } from "#lib/components/ui";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { gradeItemDetail } from "#lib/gradebook/itemDetail";
  import { termRuns, type YearColumn } from "#lib/gradebook/gradebookView";
  import { itemCategory } from "#lib/gradebook/schemes";
  import SortHeaderCell from "#lib/components/scanning/SortHeaderCell.svelte";

  interface Props {
    scheme: GradingScheme;
    columns: readonly YearColumn[];
    courseId: string;
    readonly: boolean;
    directionOf: (key: string) => "asc" | "desc" | null;
    onSort: (key: string) => void;
    onEditItem: (item: GradeItemRecord) => void;
    onInfo: (item: GradeItemRecord, el: HTMLElement) => void;
  }

  let { scheme, columns, courseId, readonly, directionOf, onSort, onEditItem, onInfo }: Props = $props();

  let runs = $derived(termRuns(columns));
  const termName = (id: string | undefined) => scheme.terms.find((x) => x.id === id)?.name ?? "–";
  const catName = (item: GradeItemRecord) => scheme.categories.find((c) => c.id === itemCategory(item, scheme))?.name ?? "";
  const shortDate = (date?: string) => (date ? new Date(date).toLocaleDateString(undefined, { day: "2-digit", month: "2-digit" }) : "");
  const metaOf = (item: GradeItemRecord) => shortDate(item.date) + (item.weight !== undefined && item.weight !== 1 ? " · ×" + String(item.weight) : "");
  const titleClass = "group inline-flex max-w-32 cursor-pointer items-center gap-1 border-0 bg-transparent p-0 text-sm font-medium text-accent underline decoration-dotted underline-offset-2 hover:decoration-solid";
  const termEdge = "[border-inline-start:2px_dashed_var(--color-line-strong)]";
  const blockEdge = "border-s-2 border-s-line-strong";
</script>

<thead class="sticky top-0 z-2">
  <tr>
    <SortHeaderCell label={$t("gradebook.table.student")} rowspan={2} class="sticky start-0 z-1 bg-surface-raised" direction={directionOf("name")} onToggle={() => onSort("name")} />
    {#each runs as run, i (i)}
      <th colspan={run.span} class="text-center {i > 0 ? termEdge : ''}">{termName(run.termId)}</th>
    {/each}
    {#each scheme.terms as term (term.id)}
      <th colspan={scheme.categories.length + 2} class="text-center {blockEdge}">{$t("gradebook.table.termAverages", { term: term.name })}</th>
    {/each}
    {#if scheme.yearAverage}
      <SortHeaderCell label={$t("gradebook.table.year")} rowspan={2} class="text-center {blockEdge}" direction={directionOf("overall")} onToggle={() => onSort("overall")} />
    {/if}
    <th rowspan="2" class="text-center">{$t("gradebook.table.development")}</th>
  </tr>
  <tr>
    {#each columns as col (col.item.id)}
      {@const item = col.item}
      {@const detail = gradeItemDetail(item, courseId)}
      <SortHeaderCell label={item.title ?? ""} class="min-w-14 text-center font-normal {col.termStart ? termEdge : ''}" direction={directionOf(`item:${item.id}`)} onToggle={() => onSort(`item:${item.id}`)}>
        <div class="flex items-center justify-center gap-0.5">
          {#if detail.kind === "page"}
            {@const tip = $t(`gradebook.table.${detail.label}`, { item: item.title ?? "" })}
            <a href={detail.href} class={titleClass} title={tip} aria-label={tip}
              ><span class="truncate {item.excluded ? 'line-through' : ''}">{item.title}</span><Icon icon={faArrowRight} class="shrink-0 text-xs" /></a
            >
          {:else}
            {@const tip = $t("gradebook.table.aboutItem", { item: item.title ?? "" })}
            <button type="button" class={titleClass} title={tip} aria-label={tip} onclick={(e) => onInfo(item, e.currentTarget)}
              ><span class="truncate {item.excluded ? 'line-through' : ''}">{item.title}</span><Icon icon={faCircleInfo} class="shrink-0 text-xs" /></button
            >
          {/if}
          {#if !readonly}
            <Button size="sm" variant="text" iconOnly icon={actionIcons.edit} ariaLabel={$t("gradebook.table.edit", { item: item.title ?? "" })} title={$t("gradebook.table.edit", { item: item.title ?? "" })} onClick={() => onEditItem(item)} />
          {/if}
        </div>
        <span class="block text-xs whitespace-nowrap text-muted">{metaOf(item)}</span>
        <span class="block max-w-24 truncate text-xs text-subtle" title={$t("gradebook.table.categoryTag", { category: catName(item) })}>{catName(item)}</span>
      </SortHeaderCell>
    {/each}
    {#each scheme.terms as term (term.id)}
      {#each scheme.categories as cat, ci (cat.id)}
        <SortHeaderCell label={`${$t("gradebook.table.average")} ${cat.name} ${term.name}`} class="text-center text-sm font-normal {ci === 0 ? blockEdge : ''}" direction={directionOf(`cat:${term.id}:${cat.id}`)} onToggle={() => onSort(`cat:${term.id}:${cat.id}`)}
          >{$t("gradebook.table.average")} <span class="block max-w-24 truncate text-xs">{cat.name} ({cat.weight})</span></SortHeaderCell
        >
      {/each}
      <SortHeaderCell label={`${$t("gradebook.table.average")} ${term.name}`} class="text-center text-sm" direction={directionOf(`term:${term.id}`)} onToggle={() => onSort(`term:${term.id}`)}>{$t("gradebook.table.average")}</SortHeaderCell>
      <th class="text-center text-sm">{$t("gradebook.table.final")}</th>
    {/each}
  </tr>
</thead>
