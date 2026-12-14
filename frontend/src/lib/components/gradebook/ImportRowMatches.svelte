<script lang="ts">
  /** The rows of an imported list paired with students (issue #375): the matched pairs, and a pick for every row the import could not pair. Shared by the grade and collected-score imports. */
  import { t } from "#lib/i18n";
  import { Select } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { RowMatch } from "#lib/gradebook/gradeImport";

  interface Props {
    members: readonly CourseMember[];
    /** Pairs with the hand picks applied. */
    matches: readonly RowMatch[];
    /** Pairs without them: a row stays in the pick list after it was picked. */
    auto: readonly RowMatch[];
    picks: ReadonlyMap<number, string | null>;
    onPick: (line: number, studentId: string | null) => void;
  }

  let { members, matches, auto, picks, onPick }: Props = $props();

  const nameOf = (id: string) => members.find((m) => m.student.id === id)?.student.studentName ?? "?";
  let matched = $derived(matches.filter((m) => m.studentId));
  let open = $derived(auto.filter((m) => !m.studentId));
  /** Students another row holds: never offered again, so two rows cannot write to one student (#467). */
  const heldElsewhere = (line: number) => new Set(matches.flatMap((x) => (x.row.line !== line && x.studentId ? [x.studentId] : [])));
</script>

{#if matched.length}
  <section class="flex flex-col gap-2">
    <h3 class="m-0 text-base font-semibold">{$t("gradebook.import.matchedTitle")}</h3>
    <ul class="m-0 max-h-40 list-none overflow-auto p-0 text-sm">
      {#each matched as m (m.row.line)}<li>{$t("gradebook.import.matchedPair", { row: m.row.name, student: nameOf(m.studentId!) })}</li>{/each}
    </ul>
  </section>
{/if}

{#if open.length}
  <section class="flex flex-col gap-2">
    <h3 class="m-0 text-base font-semibold">{$t("gradebook.import.unmatchedTitle")}</h3>
    <p class="m-0 text-sm text-muted">{$t("gradebook.import.unmatchedHint")}</p>
    <ul class="m-0 flex list-none flex-col gap-2 p-0">
      {#each open as m (m.row.line)}
        <li class="grid grid-cols-1 items-center gap-1 @md:grid-cols-2">
          <span class="min-w-0 truncate">{m.row.number ? `${m.row.number}. ` : ""}{m.row.name}</span>
          <Select size="sm" aria-label={m.row.name} value={picks.get(m.row.line) ?? ""} onchange={(e: Event) => onPick(m.row.line, (e.currentTarget as HTMLSelectElement).value || null)}>
            <option value="">{$t("gradebook.import.skip")}</option>
            {#each members.filter((member) => !heldElsewhere(m.row.line).has(member.student.id)) as member (member.student.id)}<option value={member.student.id}>{member.student.studentName}</option>{/each}
          </Select>
        </li>
      {/each}
    </ul>
  </section>
{/if}
