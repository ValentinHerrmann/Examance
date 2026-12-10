<script lang="ts">
  /** The loud warning before a group edit deletes grades (issue #434, `teamRegrade.ts`): lists per group and per student what is deleted and who takes over which group's values. */
  import { t } from "#lib/i18n";
  import { ConfirmDialog } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import type { RegradeImpact } from "#lib/gradebook/teamRegrade";

  interface Props {
    impact: RegradeImpact;
    members: readonly CourseMember[];
    busy?: boolean;
    error?: string;
    onConfirm: () => void;
    onCancel: () => void;
  }

  let { impact, members, busy = false, error = "", onConfirm, onCancel }: Props = $props();

  const nameOf = (id: string) => members.find((m) => m.student.id === id)?.student.studentName ?? "?";
  const dropped = $derived(new Set(impact.dropped.map((t) => t.id)));
  /** Students of a dropped group are listed under it, not again one by one. */
  const movers = $derived(impact.cleared.filter((c) => !c.fromTeam || !dropped.has(c.fromTeam.id)));
  const droppedNames = (teamId: string) => impact.cleared.filter((c) => c.fromTeam?.id === teamId).map((c) => nameOf(c.studentId));
</script>

<ConfirmDialog open role="alertdialog" severity="danger" title={$t("gradebook.regrade.title")} message={$t("gradebook.regrade.intro")} confirmText={$t("gradebook.regrade.confirm")} cancelText={$t("gradebook.regrade.cancel")} {busy} {error} {onConfirm} {onCancel}>
  <ul class="m-0 flex flex-col gap-1 ps-5 text-sm">
    {#each impact.dropped as team (team.id)}
      {@const names = droppedNames(team.id)}
      <li>{$t("gradebook.regrade.groupGone", { name: team.name, students: names.join(", ") || "–" })}</li>
    {/each}
    {#each movers as c (c.studentId)}
      <li>{c.fromTeam ? $t("gradebook.regrade.leftGroup", { name: nameOf(c.studentId), group: c.fromTeam.name }) : $t("gradebook.regrade.leftSolo", { name: nameOf(c.studentId) })}</li>
    {/each}
    {#each impact.inherit as i (i.studentId)}
      <li>{$t("gradebook.regrade.inherits", { name: nameOf(i.studentId), group: i.team.name })}</li>
    {/each}
  </ul>
  <p class="m-0 text-sm">{$t("gradebook.regrade.keep")}</p>
</ConfirmDialog>
