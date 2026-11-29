<script lang="ts">
  /** One permission tile of the agent token dialog; `marked` outlines a student-data tile until the local-AI acknowledgement is ticked (issue #361). */
  import { t } from "#lib/i18n";
  import type { AgentScopeInfo } from "#lib/api/agentTokens";
  import { OptionTile } from "#lib/components/ui";

  interface Props {
    info: AgentScopeInfo;
    text: string;
    checked: boolean;
    disabled: boolean;
    marked?: boolean;
    onToggle: (on: boolean) => void;
  }

  let { info, text, checked, disabled, marked = false, onToggle }: Props = $props();
</script>

<div class={["rounded-md", marked && "ring-2 ring-warning ring-offset-2 ring-offset-surface-raised"]}>
  <OptionTile type="checkbox" compact {checked} disabled={disabled || info.unavailable_reason !== null} title={$t(`agents.scopes.${info.scope}.title`)} {text} {onToggle} />
</div>
