<script lang="ts">
  // Warns where a version differs from the base version in positions, points or MC block shape (issues #339, #348); nothing is blocked. Used by the Exam and Print steps.
  import { structureIssues, versionShape, type StructureIssue, type VersionContent } from "#lib/exam/versions";
  import { t } from "#lib/i18n";
  import { Alert } from "#lib/components/ui";

  interface Props {
    base: VersionContent | undefined;
    current: VersionContent;
    baseLabel: string;
    label: string;
    class?: string;
  }

  let { base, current, baseLabel, label, class: className = "" }: Props = $props();

  let issues: StructureIssue[] = $derived(base ? structureIssues(versionShape(base), versionShape(current)) : []);

  function line(issue: StructureIssue): string {
    if (issue.kind === "count") return $t("versions.structureCount", { base: baseLabel, base_count: issue.base, other_count: issue.other });
    if (issue.kind === "points") return $t("versions.structurePoints", { position: issue.position, base: issue.base, other: issue.other });
    return $t("versions.structureMc", { position: issue.position });
  }
</script>

{#if issues.length > 0}
  <Alert severity="warning" title={$t("versions.structureTitle", { label, base: baseLabel })} class={className}>
    <ul class="m-0 list-disc ps-5">
      {#each issues as issue, i (i)}
        <li>{line(issue)}</li>
      {/each}
    </ul>
    <p class="m-0 mt-1 text-sm">{$t("versions.structureHint")}</p>
  </Alert>
{/if}
