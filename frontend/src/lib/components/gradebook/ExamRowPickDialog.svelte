<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** Students with several graded papers in one exam (re-sit, double scan, #467): none counts until the teacher picks the paper here; the pick is stored on the exam item (`examRowPicks`). */
  import { untrack } from "svelte";
  import { t } from "#lib/i18n";
  import { Button, Field, Modal, Select } from "#lib/components/ui";
  import type { GradeItemRecord } from "#lib/db/schema";
  import type { ExamGradeChoice, ExamGrades } from "#lib/gradebook/examGrades";
  import { gradeItemRepository } from "#lib/repositories/gradebookRepository";
  import { formatStudentName } from "#lib/utils/studentQr";

  interface Props {
    /** The course's exam items. */
    items: readonly GradeItemRecord[];
    examGrades: ReadonlyMap<string, ExamGrades>;
    nameOf: (studentId: string) => string;
    key: CryptoKey | null;
    onSaved: () => void;
    onClose: () => void;
  }

  let { items, examGrades, nameOf, key, onSaved, onClose }: Props = $props();

  interface Conflict {
    item: GradeItemRecord;
    studentId: string;
    choices: ExamGradeChoice[];
  }

  const conflicts: Conflict[] = untrack(() =>
    items.flatMap((item) => {
      const found = item.examId ? examGrades.get(item.examId)?.conflicts : undefined;
      return [...(found ?? [])].map(([studentId, choices]) => ({ item, studentId, choices }));
    })
  );
  // Local edit buffer: "item|student" → picked pseudonym ("" = none counts).
  let picked = $state<Record<string, string>>(untrack(() => Object.fromEntries(conflicts.map((c) => [`${c.item.id}|${c.studentId}`, c.item.examRowPicks?.[c.studentId] ?? ""]))));
  let busy = $state(false);
  let error = $state("");

  const choiceLabel = (c: ExamGradeChoice) =>
    [c.grade.label, formatStudentName(c.name), c.code, c.grade.provisional ? $t("gradebook.examPick.provisional") : ""].filter(Boolean).join(" · ");

  async function save() {
    busy = true;
    error = "";
    try {
      for (const item of new Set(conflicts.map((c) => c.item))) {
        const picks = { ...item.examRowPicks };
        for (const c of conflicts.filter((x) => x.item === item)) {
          const p = picked[`${item.id}|${c.studentId}`];
          if (p) picks[c.studentId] = p;
          else delete picks[c.studentId];
        }
        await gradeItemRepository.save({ ...item, examRowPicks: Object.keys(picks).length ? picks : undefined }, key); // NOSONAR: one item at a time
      }
      onSaved();
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal open title={$t("gradebook.examPick.title")} size="medium" {onClose} {error}>
  <p class="mt-0 mb-4 text-sm text-muted">{$t("gradebook.examPick.hint")}</p>
  <div class="flex flex-col gap-3">
    {#each conflicts as c (`${c.item.id}|${c.studentId}`)}
      <Field label={`${formatStudentName(nameOf(c.studentId))} · ${c.item.title ?? ""}`}>
        {#snippet children({ id })}
          <Select {id} bind:value={picked[`${c.item.id}|${c.studentId}`]} disabled={busy}>
            <option value="">{$t("gradebook.examPick.none")}</option>
            {#each c.choices as choice (choice.pseudonym)}<option value={choice.pseudonym}>{choiceLabel(choice)}</option>{/each}
          </Select>
        {/snippet}
      </Field>
    {/each}
  </div>
  {#snippet footer()}
    <Button variant="outlined" severity="secondary" disabled={busy} onClick={onClose}>{$t("common.cancel")}</Button>
    <Button loading={busy} disabled={busy} onClick={save}>{$t("common.save")}</Button>
  {/snippet}
</Modal>
