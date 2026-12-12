<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ExamRecord } from "#lib/db/schema";
  import { COURSE_FIELDS } from "#lib/exam/examHeaderDiff";
  import type { ExamMergeChoice } from "#lib/exam/examMergeChoice";
  import type { ExamStructureView } from "#lib/exam/examStructure";
  import { t } from "#lib/i18n";
  import { Checkbox } from "#lib/components/ui";
  import ExamFieldTable from "./ExamFieldTable.svelte";
  import ExamStructureOutline from "./ExamStructureOutline.svelte";

  type LogoLoad = () => Promise<Uint8Array | null>;

  /** The parts the propose, review and update dialogs share, in one order (issue #251): the field table, the order-and-structure part, then the caller's exercise rows. */
  interface Props {
    choice: ExamMergeChoice;
    /** Changed content fields (server names, `logo`). */
    fields: string[];
    current: ExamRecord | null;
    proposed: ExamRecord | null;
    currentLabel: string;
    proposedLabel: string;
    logos?: { current: LogoLoad; proposed: LogoLoad };
    /** The order-and-structure part is offered. */
    structure: boolean;
    /** Both structures for the outline; null shows the tick only. */
    outline: { current: ExamStructureView; proposed: ExamStructureView } | null;
    hasExercises: boolean;
    /** The exercise rows: changed, added, removed. */
    children: Snippet;
  }

  let { choice = $bindable(), fields, current, proposed, currentLabel, proposedLabel, logos, structure, outline, hasExercises, children }: Props = $props();
</script>

{#if fields.length > 0}
  <section class="flex min-w-0 flex-col gap-2">
    <h3 class="m-0 text-base font-semibold text-content">{$t("examSharing.merge.fieldsHeading")}</h3>
    {#if fields.some((f) => COURSE_FIELDS.includes(f))}
      <p class="m-0 text-sm text-muted">{$t("examSharing.merge.courseNote")}</p>
    {/if}
    <ExamFieldTable {fields} {current} {proposed} {currentLabel} {proposedLabel} {logos} bind:checked={choice.fields} />
  </section>
{/if}
{#if structure}
  <section class="flex min-w-0 flex-col gap-2 rounded-md border border-line p-3">
    <Checkbox bind:checked={choice.structure} label={$t("examSharing.merge.structure")} />
    <p class="m-0 text-sm text-muted">{$t("examSharing.merge.structureNote")}</p>
    {#if outline}
      <ExamStructureOutline current={outline.current} proposed={outline.proposed} {currentLabel} {proposedLabel} />
    {/if}
  </section>
{/if}
{#if hasExercises}
  <h3 class="m-0 text-base font-semibold text-content">{$t("examSharing.merge.exercises")}</h3>
  {@render children()}
{/if}
