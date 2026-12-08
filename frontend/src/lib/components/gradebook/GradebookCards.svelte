<script lang="ts">
  /** The grade table on phones (docs/dev/gradebook.md "Visualisation"): the class card first, then one card per student in the chosen order; the order is picked from a list instead of the table's column headers. */
  import { t } from "#lib/i18n";
  import { Field, Select } from "#lib/components/ui";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import type { ValueOf } from "#lib/gradebook/averages";
  import { classSeries } from "#lib/gradebook/insights";
  import type { GradebookRow, GradebookSort, GradebookView } from "#lib/gradebook/gradebookView";
  import GradebookCard from "./GradebookCard.svelte";
  import GradebookClassCard from "./GradebookClassCard.svelte";

  interface Props {
    scheme: GradingScheme;
    items: readonly GradeItemRecord[];
    view: GradebookView;
    rows: readonly GradebookRow[];
    valueOf: ValueOf;
    finals: ReadonlyMap<string, GradeItemRecord>;
    readonly: boolean;
    courseId: string;
    sort: GradebookSort;
    onSortChange: (sort: GradebookSort) => void;
    onCell: (item: GradeItemRecord, studentId: string, cell: HTMLElement) => void;
    onStudent?: (studentId: string) => void;
  }

  let { scheme, items, view, rows, valueOf, finals, readonly, courseId, sort, onSortChange, onCell, onStudent = undefined }: Props = $props();

  let classMeans = $derived(new Map(classSeries(scheme, items, view.ids, valueOf, "year").map((p) => [p.item.id, p.mean])));
  const ORDERS = ["", "name:best", "overall:best", "overall:worst"] as const;
  let order = $derived(sort ? `${sort.key}:${sort.dir}` : "");
  function pick(value: string) {
    const at = value.lastIndexOf(":");
    onSortChange(at < 0 ? null : { key: value.slice(0, at), dir: value.slice(at + 1) === "worst" ? "worst" : "best" });
  }
</script>

<div class="grid gap-3">
  <Field compact label={$t("gradebook.cards.sort")}>
    {#snippet children({ id })}
      <Select {id} size="sm" value={ORDERS.includes(order as (typeof ORDERS)[number]) ? order : ""} onchange={(e) => pick(e.currentTarget.value)}>
        <option value="">{$t("gradebook.cards.classOrder")}</option>
        <option value="name:best">{$t("gradebook.cards.byName")}</option>
        <option value="overall:best">{$t("gradebook.cards.bestFirst")}</option>
        <option value="overall:worst">{$t("gradebook.cards.worstFirst")}</option>
      </Select>
    {/snippet}
  </Field>
  <GradebookClassCard {scheme} {items} {view} {valueOf} {courseId} />
  {#each rows as row (row.sid)}
    <GradebookCard {scheme} {items} {view} {row} {valueOf} {classMeans} {finals} {readonly} {courseId} {onCell} {onStudent} />
  {/each}
</div>
