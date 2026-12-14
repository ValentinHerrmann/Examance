<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** Merges a scan into another scan, or assigns it to a student without one (docs/dev/multi_sheet_exams.md "Merge and assign"): the repair for a student's pages that ended up in two scans or under no student. An `ID-x` scan suggests the student with sticker ID x. Opened through `open`. */
  import { get } from "svelte/store";
  import { t, translate } from "#lib/i18n";
  import { Button, Field, Modal, Select, Spinner } from "#lib/components/ui";
  import { sessionStore } from "#lib/stores/session";
  import { examNavContext } from "#lib/stores/shell";
  import { joinKey } from "#lib/crypto/pseudonymKey";
  import { studentRepository } from "#lib/repositories/studentRepository";
  import type { StudentRecord } from "#lib/db/schema";
  import { assignScan, mergeScans, previewMerge, SplitRefused, type ScanRef } from "#lib/scan/scanActions";
  import { idOfFallbackCode, stickerIdOf } from "#lib/scan/pageGrouping";
  import type { MergePlan } from "#lib/scan/pageArrangement";
  import { fmt } from "#lib/utils/format";

  /** A row of the scan list. */
  export interface MergeItem extends ScanRef {
    fallbackCode: string;
    studentName?: string;
    studentNumber?: string;
  }

  interface Props {
    examId: string;
    /** After a merge or assignment, with the message to show. */
    onDone: (message: string) => void;
  }

  let { examId, onDone }: Props = $props();

  let source = $state.raw<MergeItem | null>(null);
  let scans = $state.raw<MergeItem[]>([]);
  let students = $state.raw<StudentRecord[]>([]);
  let choice = $state("");
  let plan = $state.raw<MergePlan | null>(null);
  let loading = $state(false);
  let planning = $state(false);
  let busy = $state(false);
  let error = $state("");
  let suggested = $state("");
  let seq = 0;

  const labelOf = (item: MergeItem) => item.studentName || item.fallbackCode;
  const keys = () => {
    const session = get(sessionStore);
    return { key: session.sessionKey, fallbackKey: session.fallbackSessionKey, exam: get(examNavContext)?.exam ?? undefined };
  };
  const messageOf = (err: unknown) => (err instanceof SplitRefused ? translate(err.key, err.params) : translate("scanning.merge.error", { message: errorText(err) }));

  /** Opens the dialog for scan *item*; *all* is the exam's scan list. */
  export async function open(item: MergeItem, all: readonly MergeItem[]): Promise<void> {
    const mine = ++seq;
    source = item;
    scans = all.filter((s) => s.id !== item.id);
    students = [];
    choice = suggested = "";
    plan = null;
    error = "";
    loading = true;
    try {
      const rows = await studentRepository.getByExamId(examId, keys().key ?? keys().fallbackKey ?? null);
      const scanned = new Set(await Promise.all(all.map((s) => joinKey({ ...s, examId }))));
      const free: StudentRecord[] = [];
      for (const st of rows) if (!st.decryptFailed && !scanned.has(await joinKey(st))) free.push(st);
      if (mine !== seq) return;
      free.sort((a, b) => (a.studentName || a.fallbackCode || "").localeCompare(b.studentName || b.fallbackCode || ""));
      students = free;
      suggested = suggestionFor(item);
      // Before `choose`, which starts its own sequence: the guard below would never clear it.
      loading = false;
      if (suggested) await choose(suggested);
    } catch (err) {
      if (mine === seq) error = messageOf(err);
    } finally {
      if (mine === seq) loading = false;
    }
  }

  /** The scan or student with the `ID-x` scan's sticker ID x (or the same student number). */
  function suggestionFor(item: MergeItem): string {
    const id = idOfFallbackCode(item.fallbackCode) ?? item.studentNumber;
    if (!id) return "";
    const scan = scans.find((s) => s.studentNumber === id);
    if (scan) return `scan:${scan.id}`;
    const at = students.findIndex((st) => st.studentNumber === id || stickerIdOf(st.pseudonymRaw) === id);
    return at >= 0 ? `student:${at}` : "";
  }

  async function choose(value: string) {
    const mine = ++seq;
    choice = value;
    plan = null;
    error = "";
    if (!source || !value.startsWith("scan:")) return;
    planning = true;
    try {
      const result = await previewMerge(examId, source.id, value.slice(5), keys());
      if (mine === seq) plan = result;
    } catch (err) {
      if (mine === seq) error = messageOf(err);
    } finally {
      if (mine === seq) planning = false;
    }
  }

  function close() {
    seq++;
    source = null;
  }

  async function apply() {
    if (!source || !choice) return;
    busy = true;
    error = "";
    try {
      let message: string;
      if (choice.startsWith("scan:")) {
        const target = scans.find((s) => s.id === choice.slice(5));
        if (!target) return;
        const result = await mergeScans(examId, source, target, keys());
        message = translate(result.reread ? "scanning.merge.merged" : "scanning.merge.mergedNoReread");
      } else {
        const mismatch = await assignScan(examId, source, students[Number(choice.slice(8))], keys());
        message = translate("scanning.merge.assigned") + (mismatch ? ` ${translate("versions.scan.mismatch", mismatch)}` : "");
      }
      close();
      onDone(message);
    } catch (err) {
      error = messageOf(err);
    } finally {
      busy = false;
    }
  }

  let planText = $derived.by(() => {
    if (choice.startsWith("student:")) return translate("scanning.merge.planAssign");
    if (!plan) return "";
    const parts = [];
    if (plan.filled.length) parts.push(translate("scanning.merge.planFill", { pages: plan.filled.join(", ") }));
    if (plan.appended) parts.push(translate("scanning.merge.planAppend", { count: plan.appended }));
    return parts.join(" ");
  });
</script>

<Modal open={source !== null} size="medium" title={source ? $t("scanning.merge.title", { label: labelOf(source) }) : ""} {error} onClose={close}>
  <p class="m-0 mb-3 text-sm text-muted">{$t("scanning.merge.intro")}</p>
  {#if loading}
    <p class="flex items-center gap-2 text-muted"><Spinner />{$t("scanning.merge.loading")}</p>
  {:else}
    <Field label={$t("scanning.merge.pick")}>
      {#snippet children({ id })}
        <Select {id} value={choice} onchange={(e) => void choose(e.currentTarget.value)}>
          <option value="">{$t("scanning.merge.none")}</option>
          {#if scans.length}
            <optgroup label={$t("scanning.merge.scanGroup")}>
              {#each scans as scan (scan.id)}
                <option value="scan:{scan.id}">{labelOf(scan)} · {$fmt.dateTime(scan.createdAt)}{suggested === `scan:${scan.id}` ? ` ${$t("scanning.merge.suggested")}` : ""}</option>
              {/each}
            </optgroup>
          {/if}
          {#if students.length}
            <optgroup label={$t("scanning.merge.studentGroup")}>
              {#each students as st, i (st.pseudonymHmac)}
                <option value="student:{i}">{st.studentName || st.fallbackCode}{suggested === `student:${i}` ? ` ${$t("scanning.merge.suggested")}` : ""}</option>
              {/each}
            </optgroup>
          {/if}
        </Select>
      {/snippet}
    </Field>
    {#if planning}
      <p class="mt-3 flex items-center gap-2 text-sm text-muted"><Spinner />{$t("scanning.merge.loading")}</p>
    {:else if planText}
      <p class="mt-3 mb-0 text-sm">{planText}</p>
    {/if}
  {/if}
  {#snippet footer()}
    <Button loading={busy} disabled={busy || loading || planning || !choice || (choice.startsWith("scan:") && !plan)} onClick={apply}>{$t("scanning.merge.apply")}</Button>
  {/snippet}
</Modal>
