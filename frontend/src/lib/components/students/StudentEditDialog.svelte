<script lang="ts">
  /** The one place to edit students, one or many at once (issue #209): name, student number, Mebis ID, Artemis ID, e-mail, time extension and large print (issue #265) per row. Side effects (renamed scanned students, changed IDs, duplicates, removed addresses) are listed before saving; the teacher may save anyway, only an empty name blocks. */
  import { failureText } from "#lib/utils/errorText";
  import { untrack } from "svelte";
  import { get } from "svelte/store";
  import { t } from "#lib/i18n";
  import { Alert, Button, Checkbox, Modal, Select, TableScroller, TextInput, actionIcons } from "#lib/components/ui";
  import type { ExamRecord, StudentRecord } from "#lib/db/schema";
  import { hasSeveralVersions, versionsOf } from "#lib/exam/versions";
  import { editWarnings, EDITABLE_FIELDS, newListedStudent, nextClassPosition, type EditableField } from "#lib/students/classList";
  import { nameKey } from "#lib/lms/contacts";
  import { studentRepository } from "#lib/repositories/studentRepository";
  import { markAllOverrides } from "#lib/courses/examOverrides";
  import { sessionStore } from "#lib/stores/session";
  import { extensionFrom, sameExtension, type ExtensionUnit } from "#lib/students/timeExtension";

  interface Props {
    students: readonly StudentRecord[];
    /** Every student of the exam, so duplicates across unselected rows are found. */
    all: readonly StudentRecord[];
    hasSubmission: (student: StudentRecord) => boolean;
    onSaved: () => void;
    onClose: () => void;
    /** Adds one new student to this exam instead of editing `students` (issue #212); it gets a sticker payload like an imported one. */
    createIn?: string;
    /** An exam with several versions (issues #339, #348) gets a column for the planned version of each student. */
    exam?: Pick<ExamRecord, "id" | "versions"> | null;
    /** Writes the edited rows somewhere else than the exam (a course's class-list rows, issue #374). */
    save?: (changed: StudentRecord[]) => Promise<void>;
    /** Adds the typed student somewhere else than an exam (a course, issue #374); opens the dialog in its add mode. */
    create?: (row: StudentRecord) => Promise<void>;
  }

  let { students, all, hasSubmission, onSaved, onClose, createIn, exam = null, save: saveRows, create }: Props = $props();
  let creating = $derived(!!createIn || !!create);
  let dialogTitle = $derived.by(() => {
    if (creating) return $t("lms.students.add.title");
    return students.length === 1 ? $t("lms.students.edit.titleOne") : $t("lms.students.edit.title", { count: students.length });
  });
  let versionChoices = $derived(exam && hasSeveralVersions(exam) ? versionsOf(exam) : null);

  /** One row of the edit buffer: the text fields, and the time extension as typed value and unit. */
  type Row = Record<EditableField, string> & { extValue: string; extUnit: ExtensionUnit; largePrint: boolean; versionId: string };
  const rowOf = (st?: StudentRecord): Row => ({
    ...(Object.fromEntries(EDITABLE_FIELDS.map((f) => [f, st?.[f] ?? ""])) as Record<EditableField, string>),
    extValue: st?.timeExtension ? String(st.timeExtension.value).replace(".", ",") : "",
    extUnit: st?.timeExtension?.unit ?? "%",
    largePrint: st?.largePrint === true,
    versionId: st?.versionId ?? "",
  });
  // Local edit buffer: one plain object per row.
  let rows = $state(untrack(() => (createIn || create ? [rowOf()] : students.map(rowOf))));
  let accepted = $state(false);
  let busy = $state(false);
  let error = $state("");

  const COLUMNS: Record<EditableField, Parameters<typeof $t>[0]> = {
    studentName: "lms.students.colName",
    studentNumber: "lms.students.colNumber",
    mebisId: "lms.students.colMebisId",
    artemisId: "lms.students.colArtemisId",
    email: "lms.students.colEmail",
  };

  function edited(base: readonly StudentRecord[] = students): StudentRecord[] {
    return base.map((st, i) => {
      const row = rows[i];
      const next: StudentRecord = { ...st };
      for (const f of EDITABLE_FIELDS) next[f] = row[f].trim() || undefined;
      next.timeExtension = extensionFrom(row.extValue, row.extUnit);
      next.largePrint = row.largePrint || undefined;
      // Only touched while the column is shown, so a single-version exam never loses a stored plan.
      if (versionChoices) next.versionId = row.versionId || undefined;
      return next;
    });
  }

  let after = $derived(creating ? [] : edited());
  let changed = $derived(after.filter((st, i) => EDITABLE_FIELDS.some((f) => (st[f] ?? "") !== (students[i][f] ?? "")) || !sameExtension(st.timeExtension, students[i].timeExtension) || !!st.largePrint !== !!students[i].largePrint || (st.versionId ?? "") !== (students[i].versionId ?? "")));
  let createNotices = $derived.by(() => {
    const name = rows[0]?.studentName.trim() ?? "";
    if (!name) return [{ key: "lms.students.edit.warn.emptyName" as const, name: "", blocking: true }];
    return all.some((st) => nameKey(st.studentName) === nameKey(name)) ? [{ key: "lms.students.add.duplicateName" as const, name, blocking: false }] : [];
  });
  let notices = $derived.by(() => {
    if (creating) return createNotices;
    const byKey = new Map(after.map((st) => [st.pseudonymHmac, st]));
    const whole = all.map((st) => byKey.get(st.pseudonymHmac) ?? st);
    return editWarnings(students, after, whole, hasSubmission);
  });
  // Text that is no number must not silently remove an extension.
  let extensionInvalid = $derived(rows.some((row) => row.extValue.trim() !== "" && !extensionFrom(row.extValue, row.extUnit)));
  let blocking = $derived(extensionInvalid || notices.some((n) => n.blocking));
  let warnings = $derived(notices.filter((n) => !n.blocking));

  async function save() {
    busy = true;
    error = "";
    try {
      const key = get(sessionStore).sessionKey;
      if (create) {
        await create(edited([{ examId: "", pseudonymHmac: "", piiCt: new Uint8Array(0), piiIv: new Uint8Array(12) }])[0]);
        onSaved();
        return;
      }
      if (saveRows) {
        await saveRows(changed);
        onSaved();
        return;
      }
      if (createIn) {
        const position = nextClassPosition(all);
        const student = { ...(await newListedStudent(createIn, rows[0])), timeExtension: extensionFrom(rows[0].extValue, rows[0].extUnit), ...(rows[0].largePrint ? { largePrint: true } : {}), ...(versionChoices && rows[0].versionId ? { versionId: rows[0].versionId } : {}) };
        await studentRepository.save(position === undefined ? student : { ...student, classPosition: position }, key);
        onSaved();
        return;
      }
      // A changed course student keeps the change through the next sync.
      for (const st of markAllOverrides(students, changed)) await studentRepository.save(st, key); // NOSONAR: one row at a time keeps the error report simple
      onSaved();
    } catch (err) {
      error = failureText($t("lms.students.edit.failed"), err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal open={true} size="large" title={dialogTitle} onClose={busy ? undefined : onClose} {error}>
  <div class="flex min-w-0 flex-col gap-4">
    <TableScroller maxHeight="max-h-96">
      <table class="data-table data-table-compact w-full">
        <thead>
          <tr>{#each EDITABLE_FIELDS as f (f)}<th>{$t(COLUMNS[f])}</th>{/each}<th>{$t("lms.students.colExtension")}</th><th>{$t("lms.students.colLargePrint")}</th>{#if versionChoices}<th>{$t("versions.column")}</th>{/if}</tr>
        </thead>
        <tbody>
          {#each rows as row, i (creating ? i : students[i].pseudonymHmac)}
            <tr>
              {#each EDITABLE_FIELDS as f (f)}
                <td><TextInput size="sm" type={f === "email" ? "email" : "text"} bind:value={row[f]} aria-label={$t(COLUMNS[f])} disabled={busy} /></td>
              {/each}
              <td>
                <div class="flex min-w-36 items-center gap-1">
                  <TextInput size="sm" inputmode="decimal" bind:value={row.extValue} invalid={row.extValue.trim() !== "" && !extensionFrom(row.extValue, row.extUnit)} aria-label={$t("lms.students.colExtension")} placeholder="0" disabled={busy} />
                  <Select size="sm" bind:value={row.extUnit} aria-label={$t("lms.students.extensionUnit")} disabled={busy}>
                    <option value="%">%</option>
                    <option value="min">{$t("lms.students.extensionMinutes")}</option>
                  </Select>
                </div>
              </td>
              <td class="text-center"><Checkbox bind:checked={row.largePrint} aria-label={$t("lms.students.colLargePrint")} disabled={busy} /></td>
              {#if versionChoices}
                <td>
                  <Select size="sm" bind:value={row.versionId} aria-label={$t("versions.column")} disabled={busy}>
                    <option value="">{$t("versions.unassigned")}</option>
                    {#each versionChoices as v (v.id)}<option value={v.id}>{$t(v.kind === "retake" ? "versions.retake" : "versions.group", { label: v.label })}</option>{/each}
                  </Select>
                </td>
              {/if}
            </tr>
          {/each}
        </tbody>
      </table>
    </TableScroller>

    {#if extensionInvalid}<Alert severity="danger">{$t("lms.students.extensionInvalid")}</Alert>{/if}
    {#if notices.length}
      <Alert severity={blocking ? "danger" : "warning"} title={$t("lms.students.edit.warnTitle")}>
        <ul class="m-0 list-disc pl-5">
          {#each notices as n, i (i)}<li>{$t(n.key, { name: n.name })}</li>{/each}
        </ul>
      </Alert>
      {#if warnings.length && !blocking}
        <Checkbox bind:checked={accepted} label={$t("lms.students.edit.accept")} disabled={busy} />
      {/if}
    {/if}
  </div>

  {#snippet footer()}
    <Button variant="outlined" severity="secondary" icon={actionIcons.remove} disabled={busy} onClick={onClose}>{$t("common.cancel")}</Button>
    <Button icon={creating ? actionIcons.add : actionIcons.edit} loading={busy} disabled={busy || (!creating && !changed.length) || blocking || (warnings.length > 0 && !accepted)} onClick={save}>
      {creating ? $t("lms.students.add.save") : $t("lms.students.edit.save", { count: changed.length })}
    </Button>
  {/snippet}
</Modal>
