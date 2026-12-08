<script lang="ts">
  import { untrack } from "svelte";
  import { t } from "#lib/i18n";
  import { gradingStore } from "#lib/grading/gradingStore";
  import { findRemark, REMARK_MAX } from "#lib/grading/closingRemark";
  import { isUnconfirmedAgentStroke } from "#lib/grading/agentSuggestions";
  import { TEXT_MARK_FONT } from "#lib/grading/strokeGeometry";
  import { TextInput } from "#lib/components/ui";
  import AgentBadge from "./AgentBadge.svelte";

  /** The closing remark of the score card (issue #361): one line below the printed score table; typing changes it, clearing removes it, an AI remark waits for Confirm. */
  interface Props {
    onSet: (text: string) => void;
    onConfirm: () => void;
  }

  let { onSet, onConfirm }: Props = $props();

  let remark = $derived(findRemark($gradingStore.currentStrokes));
  let open = $derived(!!remark && isUnconfirmedAgentStroke(remark));
  let loaded = $derived($gradingStore.strokesSubmissionId !== null);
  let draft = $state("");

  function commit() {
    if (draft.trim() !== (remark?.text ?? "")) onSet(draft);
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key !== "Enter" || e.isComposing) return;
    e.preventDefault();
    commit();
  }

  // The field follows the stored remark: another student, undo, an AI write.
  $effect.pre(() => {
    const text = remark?.text ?? "";
    untrack(() => (draft = text));
  });
</script>

<div class="flex flex-col gap-1 px-2 py-1.5">
  <div class="flex items-center gap-1">
    <label for="closing-remark" class="min-w-0 flex-1 truncate text-xs font-semibold text-muted" title={$t("grading.remark.hint")}>{$t("grading.remark.label")}</label>
    {#if open}
      <AgentBadge title={$t("grading.remark.aiHint")} {onConfirm} />
    {/if}
  </div>
  <TextInput
    id="closing-remark"
    bind:value={draft}
    size="sm"
    maxlength={REMARK_MAX}
    disabled={!loaded}
    placeholder={$t("grading.remark.placeholder")}
    style="font-family: {TEXT_MARK_FONT.family}"
    onchange={commit}
    onkeydown={onKeydown}
  />
</div>
