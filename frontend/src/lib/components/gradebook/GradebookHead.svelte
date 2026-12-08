<script lang="ts">
  /** The grade table's two header rows (docs/dev/gradebook.md "Visualisation"): terms over the year's grade columns (a dashed edge where a term starts), then each term's averages block and the year block. A slim item header (type icon, date) sorts; its info icon opens the item's details. A collapsed term is one narrow toggle column; the collapsed year shows only its average. */
  import { t } from "#lib/i18n";
  import { faChevronLeft, faChevronRight, faCircleInfo } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { YEAR, termRuns, type YearColumn } from "#lib/gradebook/gradebookView";
  import { ITEM_TYPE_ICONS } from "#lib/gradebook/itemTypeIcons";
  import SortHeaderCell from "#lib/components/scanning/SortHeaderCell.svelte";

  interface Props {
    scheme: GradingScheme;
    columns: readonly YearColumn[];
    /** Open averages blocks: term ids and `YEAR`. */
    open: ReadonlySet<string>;
    directionOf: (key: string) => "asc" | "desc" | null;
    onSort: (key: string) => void;
    onToggle: (blockId: string) => void;
    onInfo: (item: GradeItemRecord, el: HTMLElement) => void;
  }

  let { scheme, columns, open, directionOf, onSort, onToggle, onInfo }: Props = $props();

  let runs = $derived(termRuns(columns));
  let yearOpen = $derived(open.has(YEAR));
  const termName = (id: string | undefined) => scheme.terms.find((x) => x.id === id)?.name ?? "–";
  const shortDate = (date?: string) => (date ? new Date(date).toLocaleDateString(undefined, { day: "2-digit", month: "2-digit" }) : "");
  const termEdge = "[border-inline-start:2px_dashed_var(--color-line-strong)]";
  const blockEdge = "border-s-2 border-s-line-strong";
  const toggleClass = "inline-flex min-h-6 cursor-pointer items-center gap-1 border-0 bg-transparent p-0.5 font-[inherit] text-inherit hover:text-accent pointer-coarse:min-h-11";
</script>

<thead class="sticky top-0 z-2">
  <tr>
    <SortHeaderCell label={$t("gradebook.table.student")} rowspan={2} class="sticky start-0 z-1 bg-surface-raised" direction={directionOf("name")} onToggle={() => onSort("name")} />
    {#each runs as run, i (i)}
      <th colspan={run.span} class="text-center {i > 0 ? termEdge : ''}">{termName(run.termId)}</th>
    {/each}
    {#each scheme.terms as term (term.id)}
      {#if open.has(term.id)}
        {@const label = $t("gradebook.table.collapseTerm", { term: $t("gradebook.table.termAverages", { term: term.name }) })}
        <th colspan={scheme.categories.length + 2} class="text-center {blockEdge}"><button type="button" class={toggleClass} title={label} aria-label={label} aria-expanded="true" onclick={() => onToggle(term.id)}><Icon icon={faChevronLeft} class="text-xs text-subtle" />{$t("gradebook.table.termAverages", { term: term.name })}</button></th>
      {:else}
        {@const label = $t("gradebook.table.expandTerm", { term: term.name })}
        <th rowspan="2" class="w-7 px-0.5 text-center {blockEdge}">
          <button type="button" class="{toggleClass} flex-col text-xs" title={label} aria-label={label} aria-expanded="false" onclick={() => onToggle(term.id)}>
            <Icon icon={faChevronRight} class="text-subtle" /><span class="[writing-mode:vertical-rl]">{term.name}</span>
          </button>
        </th>
      {/if}
    {/each}
    {#if scheme.yearAverage}
      {#if yearOpen}
        {@const label = $t("gradebook.table.collapseTerm", { term: $t("gradebook.table.year") })}
        <th colspan={scheme.categories.length + 1} class="text-center {blockEdge}"><button type="button" class={toggleClass} title={label} aria-label={label} aria-expanded="true" onclick={() => onToggle(YEAR)}><Icon icon={faChevronLeft} class="text-xs text-subtle" />{$t("gradebook.table.year")}</button></th>
      {:else}
        <SortHeaderCell label={$t("gradebook.table.year")} rowspan={2} class="text-center whitespace-nowrap {blockEdge}" direction={directionOf("overall")} onToggle={() => onSort("overall")}>
          {#snippet after()}
            {@const label = $t("gradebook.table.expandTerm", { term: $t("gradebook.table.year") })}
            <button type="button" class="{toggleClass} ms-1" title={label} aria-label={label} aria-expanded="false" onclick={() => onToggle(YEAR)}><Icon icon={faChevronRight} class="text-xs text-subtle" /></button>
          {/snippet}
        </SortHeaderCell>
      {/if}
    {/if}
    <th rowspan="2" class="text-center">{$t("gradebook.table.development")}</th>
  </tr>
  <tr>
    {#each columns as col (col.item.id)}
      {@const item = col.item}
      {@const title = item.title ?? ""}
      <SortHeaderCell label={title} quietIdle class="w-12 px-0.5 text-center font-normal whitespace-nowrap {col.termStart ? termEdge : ''}" direction={directionOf(`item:${item.id}`)} onToggle={() => onSort(`item:${item.id}`)}>
        {#snippet inner()}
          <span class="flex flex-col items-center leading-tight">
            <Icon icon={ITEM_TYPE_ICONS[item.type ?? "other"]} class="text-sm text-accent" />
            <span class="text-xs text-muted tabular-nums {item.excluded ? 'line-through' : ''}">{shortDate(item.date)}</span>
          </span>
        {/snippet}
        {#snippet after()}
          {@const tip = $t("gradebook.table.aboutItem", { item: title })}
          <button type="button" class="inline-flex min-h-6 cursor-pointer items-center border-0 bg-transparent p-0.5 align-top text-xs text-subtle hover:text-accent pointer-coarse:min-h-11" title={tip} aria-label={tip} onclick={(e) => onInfo(item, e.currentTarget)}><Icon icon={faCircleInfo} /></button>
        {/snippet}
      </SortHeaderCell>
    {/each}
    {#each scheme.terms as term (term.id)}
      {#if open.has(term.id)}
        {#each scheme.categories as cat, ci (cat.id)}
          <SortHeaderCell label={`${$t("gradebook.table.average")} ${cat.name} ${term.name}`} class="text-center text-sm font-normal {ci === 0 ? blockEdge : ''}" direction={directionOf(`cat:${term.id}:${cat.id}`)} onToggle={() => onSort(`cat:${term.id}:${cat.id}`)}
            >{$t("gradebook.table.average")} <span class="block max-w-20 truncate text-xs">{cat.name} ({cat.weight})</span></SortHeaderCell
          >
        {/each}
        <SortHeaderCell label={`${$t("gradebook.table.average")} ${term.name}`} class="text-center text-sm" direction={directionOf(`term:${term.id}`)} onToggle={() => onSort(`term:${term.id}`)}>{$t("gradebook.table.average")}</SortHeaderCell>
        <th class="text-center text-sm">{$t("gradebook.table.final")}</th>
      {/if}
    {/each}
    {#if scheme.yearAverage && yearOpen}
      {#each scheme.categories as cat, ci (cat.id)}
        <SortHeaderCell label={`${$t("gradebook.table.average")} ${cat.name} ${$t("gradebook.table.year")}`} class="text-center text-sm font-normal {ci === 0 ? blockEdge : ''}" direction={directionOf(`cat:${YEAR}:${cat.id}`)} onToggle={() => onSort(`cat:${YEAR}:${cat.id}`)}
          >{$t("gradebook.table.average")} <span class="block max-w-20 truncate text-xs">{cat.name} ({cat.weight})</span></SortHeaderCell
        >
      {/each}
      <SortHeaderCell label={`${$t("gradebook.table.average")} ${$t("gradebook.table.year")}`} class="text-center text-sm" direction={directionOf("overall")} onToggle={() => onSort("overall")}>{$t("gradebook.table.average")}</SortHeaderCell>
    {/if}
  </tr>
</thead>
