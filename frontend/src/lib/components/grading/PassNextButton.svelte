<script lang="ts">
  // Leaf: subscribes to gradingStore directly (scoped exception, see #lib/grading/gradingStore.ts). A pass's main button in the header row (issue #236): "Confirm and next" while the shown student's AI suggestion is open (each one confirmed on its own, issue #368), else "Next student".
  import { gradingStore } from "#lib/grading/gradingStore";
  import { isUnconfirmedAgentUnit } from "#lib/grading/agentSuggestions";
  import { t } from "#lib/i18n";
  import { faCheck } from "@fortawesome/free-solid-svg-icons";
  import { Button, actionIcons } from "#lib/components/ui";

  interface Props {
    exerciseId: string;
    /** A part pass confirms only its part (`agentUnitPart`, issue #237). */
    part?: { key: string };
    onConfirmNext: () => void;
  }

  let { exerciseId, part, onConfirmNext }: Props = $props();

  // The store refuses a confirmation while the scan loads (its marks are not there yet).
  let loadingScan = $derived($gradingStore.strokesSubmissionId === null);
  let confirming = $derived(isUnconfirmedAgentUnit($gradingStore.mcState[exerciseId]?.omrMeta, part));
  let hint = $derived.by(() => {
    if (loadingScan) return $t("scanning.check.ai.waitForScan");
    return confirming ? $t("grading.pass.confirmKey") : $t("grading.actions.nextKey");
  });
</script>

<Button size="sm" icon={confirming ? faCheck : undefined} iconRight={confirming ? undefined : actionIcons.next} onClick={onConfirmNext} disabled={loadingScan} title={hint}>
  {confirming ? $t("scanning.check.ai.confirmNext") : $t("grading.pass.next")}
</Button>
