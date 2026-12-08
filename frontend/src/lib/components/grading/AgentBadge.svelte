<script lang="ts">
  /** The "AI" mark of an AI agent's suggestion (issues #361, #387): a button that confirms it while open, a grey pill once confirmed. */
  import { t } from "#lib/i18n";
  import { faRobot } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";

  interface Props {
    confirmed?: boolean;
    /** Tooltip. */
    title: string;
    onConfirm?: () => void;
  }

  let { confirmed = false, title, onConfirm }: Props = $props();
</script>

{#if confirmed}
  <span class="inline-flex shrink-0 items-center gap-1 rounded-full bg-surface-inset px-1.5 py-0.5 text-xs font-semibold text-muted" {title}><Icon icon={faRobot} />{$t("grading.agent.badge")}</span>
{:else}
  <button
    type="button"
    class="inline-flex shrink-0 items-center gap-1 rounded-full bg-warning/20 px-1.5 py-0.5 text-xs font-semibold text-warning-fg pointer-coarse:min-h-7"
    {title}
    onclick={(e) => { e.stopPropagation(); onConfirm?.(); }}
  >
    <Icon icon={faRobot} />{$t("grading.agent.badge")}<span class="font-normal">· {$t("grading.agent.confirm")}</span>
  </button>
{/if}
