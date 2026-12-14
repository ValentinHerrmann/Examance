<script lang="ts">
  /** One student's school year at a glance (docs/dev/gradebook.md "Visualisation"): every counting grade over the whole year against the class mean, term and category averages beside the class's, the student's quarter of the class and the risk note. Read-only; opened through `open(studentId)`. */
  import { t } from "#lib/i18n";
  import { Alert, Badge, Modal } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import { isActive } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, GradingScheme } from "#lib/db/schema";
  import { studentAverages, type StudentAverages, type ValueOf } from "#lib/gradebook/averages";
  import { headlineAverage } from "#lib/gradebook/gradebookView";
  import { atRisk, quartileOf, riskThresholdOf, termStarts, timeline } from "#lib/gradebook/insights";
  import { formatAverage, formatGrade } from "#lib/gradebook/scales";
  import GradeLineChart from "./GradeLineChart.svelte";
  import { round2 } from "#lib/utils/decimals";

  interface Props {
    scheme: GradingScheme;
    /** The course's first school year (`courseStartYear`), so dates find their term in a course over several years. */
    startYear?: number | null;
    items: readonly GradeItemRecord[];
    members: readonly CourseMember[];
    valueOf: ValueOf;
  }

  let { scheme, startYear = null, items, members, valueOf }: Props = $props();

  let studentId = $state<string | null>(null);

  /** Shows the overview of one student. */
  export function open(id: string) {
    studentId = id;
  }

  const formatValue = (v: number) => (scheme.scale === "grades" ? formatGrade(v) : String(round2(v)));
  const mean = (values: (number | null)[]) => {
    const present = values.filter((v): v is number => v !== null);
    return present.length ? present.reduce((a, b) => a + b, 0) / present.length : null;
  };

  let student = $derived(members.find((m) => m.student.id === studentId));
  let ids = $derived(members.filter((m) => isActive(m.enrolment)).map((m) => m.student.id));
  let ordered = $derived(timeline(scheme, items, "year"));
  let chartRows = $derived(
    studentId
      ? ordered.map((item) => ({ label: item.title ?? "", value: valueOf(item.id, studentId ?? ""), ref: mean(ids.map((id) => valueOf(item.id, id))) }))
      : []
  );
  let boundaries = $derived(termStarts(scheme, ordered, startYear).map((s) => ({ at: s.at, label: scheme.terms.find((x) => x.id === s.termId)?.name ?? "" })));

  /** Per term and for the whole year: the student's and the class's averages. */
  let averages = $derived.by(() => {
    if (!studentId) return null;
    const sid = studentId;
    const scopes = [...scheme.terms.map((term) => ({ id: term.id, name: term.name })), { id: "year", name: $t("gradebook.wholeYear") }];
    return scopes.map((scope) => {
      const own = studentAverages(scheme, items, sid, valueOf, scope.id, startYear);
      const all = ids.map((id) => studentAverages(scheme, items, id, valueOf, scope.id, startYear));
      return {
        ...scope,
        ownAverages: own,
        allAverages: all,
        own: own.overall,
        cls: mean(all.map((a) => a.overall)),
        categories: scheme.categories.map((cat) => ({ name: cat.name, own: own.categories.get(cat.id) ?? null, cls: mean(all.map((a) => a.categories.get(cat.id) ?? null)) })),
      };
    });
  });
  /** The table's headline (year average, else latest term), so the panel flags the same students as the table (#467). */
  let headline = $derived.by(() => {
    const year = averages?.at(-1);
    if (!averages || !year) return null;
    const terms = averages.slice(0, -1);
    const of = (pick: (scope: NonNullable<typeof year>) => StudentAverages) => headlineAverage(scheme, new Map(terms.map((scope) => [scope.id, pick(scope)])), pick(year).overall).value;
    return { own: of((scope) => scope.ownAverages), all: ids.map((_, i) => of((scope) => scope.allAverages[i])).filter((v): v is number => v !== null) };
  });
  let quartile = $derived(headline && headline.own !== null ? quartileOf(headline.own, headline.all, scheme.scale) : null);
  let risky = $derived(atRisk(headline?.own ?? null, scheme));
  const QUARTILE_SEVERITY = { 1: "success", 2: "secondary", 3: "secondary", 4: "warning" } as const;
  const cell = (v: number | null) => (v === null ? "–" : formatAverage(v));
</script>

<Modal open={!!student} title={student?.student.studentName ?? ""} size="large" closeOnBackdrop onClose={() => (studentId = null)}>
  {#if student && averages}
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-center gap-2">
        {#if quartile}<Badge severity={QUARTILE_SEVERITY[quartile]} title={$t("gradebook.insight.quartileHint")}>{$t("gradebook.insight.quartile", { quartile })}</Badge>{/if}
        <span class="text-sm text-muted">{$t("gradebook.insight.legend")}</span>
      </div>
      {#if risky && headline?.own !== null && headline?.own !== undefined}
        <Alert severity="warning">{$t("gradebook.insight.atRisk", { value: formatAverage(headline.own), threshold: formatValue(riskThresholdOf(scheme)) })}</Alert>
      {/if}
      {#if chartRows.some((r) => r.value !== null)}
        <GradeLineChart rows={chartRows} scale={scheme.scale} {boundaries} format={formatValue} refLabel={$t("gradebook.insight.classShort")} ariaLabel={$t("gradebook.insight.chartLabel", { student: student.student.studentName ?? "" })} />
      {:else}
        <p class="m-0 text-muted">{$t("gradebook.insight.noGrades")}</p>
      {/if}
      <div class="overflow-x-auto">
        <table class="data-table data-table-compact">
          <thead>
            <tr>
              <th></th>
              {#each averages as scope (scope.id)}<th colspan="2" class="text-center">{scope.name}</th>{/each}
            </tr>
            <tr>
              <th></th>
              {#each averages as scope (scope.id)}
                <th class="text-center text-sm font-normal">{$t("gradebook.insight.student")}</th>
                <th class="text-center text-sm font-normal text-muted">{$t("gradebook.insight.classShort")}</th>
              {/each}
            </tr>
          </thead>
          <tbody>
            {#each scheme.categories as cat, i (cat.id)}
              <tr>
                <th scope="row" class="text-start font-normal">{cat.name}</th>
                {#each averages as scope (scope.id)}
                  <td class="text-center tabular-nums">{cell(scope.categories[i].own)}</td>
                  <td class="text-center text-muted tabular-nums">{cell(scope.categories[i].cls)}</td>
                {/each}
              </tr>
            {/each}
            <tr>
              <th scope="row" class="text-start">{$t("gradebook.table.overall")}</th>
              {#each averages as scope (scope.id)}
                <td class="text-center font-bold tabular-nums">{cell(scope.own)}</td>
                <td class="text-center text-muted tabular-nums">{cell(scope.cls)}</td>
              {/each}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  {/if}
</Modal>
