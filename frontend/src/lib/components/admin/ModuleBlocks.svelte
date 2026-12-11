<script lang="ts">
  // The app modules an admin blocks for an account or domain (issue #219), rendered from the server's catalogue: `inline` folds away under the switches, `button` opens them in a dialog (the wide table). Blocking a module blocks the ones that need it.
  import type { ModuleName } from "#lib/stores/capabilities";
  import { moduleStates } from "#lib/modules/modules";
  import { t } from "#lib/i18n";
  import { Button, CollapsibleSection, Modal } from "#lib/components/ui";
  import ModuleBlockList from "./ModuleBlockList.svelte";

  interface Props {
    blocked: readonly ModuleName[];
    disabled?: boolean;
    variant?: "inline" | "button";
    /** The account or domain, for the dialog title. */
    name?: string;
    onChange: (blocked: ModuleName[]) => void;
  }

  let { blocked, disabled = false, variant = "inline", name = "", onChange }: Props = $props();
  let open = $state(false);
  let summary = $derived(blocked.length ? $t("modules.admin.blockedCount", { count: blocked.length }) : $t("modules.admin.noneBlocked"));
</script>

{#if $moduleStates.length > 0}
  {#if variant === "button"}
    <Button size="sm" variant="text" severity="secondary" {disabled} onClick={() => (open = true)}>{summary}</Button>
    <Modal {open} size="small" title={$t("modules.admin.dialogTitle", { name })} closeOnBackdrop onClose={() => (open = false)}>
      <ModuleBlockList {blocked} {disabled} {onChange} />
    </Modal>
  {:else}
    <CollapsibleSection title={`${$t("modules.admin.heading")}: ${summary}`} {open} onToggle={(next) => (open = next)}>
      <ModuleBlockList {blocked} {disabled} {onChange} />
    </CollapsibleSection>
  {/if}
{/if}
