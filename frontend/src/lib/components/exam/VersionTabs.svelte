<script lang="ts">
  // The version tabs of an exam step (issues #339, #348): A | B | … | N | N2, with "+" for a new group or retake. Hidden while the exam has one version and nothing can be added.
  import type { ExamVersion, ExamVersionKind } from "#lib/db/schema";
  import { t } from "#lib/i18n";
  import { Menu, MenuItem, Tabs } from "#lib/components/ui";
  import { faLayerGroup, faPlus, faRotate } from "@fortawesome/free-solid-svg-icons";

  interface Props {
    versions: ExamVersion[];
    value: string;
    onChange: (versionId: string) => void;
    /** Shows the "+" menu; omitted on steps that only read versions (Print, Results). */
    onAdd?: (kind: ExamVersionKind) => void;
    canAddGroup?: boolean;
    canAddRetake?: boolean;
    /** Prepends an "All" tab with this id (Results filter). */
    allId?: string;
    class?: string;
  }

  let { versions, value, onChange, onAdd, canAddGroup = false, canAddRetake = false, allId, class: className = "" }: Props = $props();

  let items = $derived([
    ...(allId ? [{ id: allId, label: $t("versions.all") }] : []),
    ...versions.map((v) => ({
      id: v.id,
      label: $t(v.kind === "retake" ? "versions.retake" : "versions.group", { label: v.label }),
      icon: v.kind === "retake" ? faRotate : faLayerGroup,
    })),
  ]);
</script>

{#if versions.length > 1 || onAdd}
  <div class="flex min-w-0 flex-wrap items-end gap-2 {className}">
    {#if versions.length > 1}
      <Tabs class="min-w-0" {items} {value} label={$t("versions.tabsLabel")} onChange={onChange} />
    {/if}
    {#if onAdd}
      <Menu label={$t("versions.add")} icon={faPlus} showLabel={versions.length <= 1} labelClass="hidden sm:inline" align="start">
        {#snippet children({ close })}
          <MenuItem icon={faLayerGroup} disabled={!canAddGroup} onSelect={() => { close(); onAdd("group"); }}>
            {canAddGroup ? $t("versions.addGroup") : $t("versions.groupsFull")}
          </MenuItem>
          <MenuItem icon={faRotate} disabled={!canAddRetake} onSelect={() => { close(); onAdd("retake"); }}>
            {canAddRetake ? $t("versions.addRetake") : $t("versions.retakesFull")}
          </MenuItem>
        {/snippet}
      </Menu>
    {/if}
  </div>
{/if}
