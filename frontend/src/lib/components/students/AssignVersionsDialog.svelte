<script lang="ts">
  /** "Assign versions" on the Students step (issues #339, #348): gives many students their version at once (alternating in list order, in blocks or randomly), with a preview of exactly what is saved. Opened through `open()`. */
  import { get } from "svelte/store";
  import { t } from "#lib/i18n";
  import { Alert, Badge, Button, Checkbox, Modal, OptionTile, Spinner, TableScroller } from "#lib/components/ui";
  import { faArrowsRotate, faLayerGroup, faShuffle, faUserGroup, faUserPlus } from "@fortawesome/free-solid-svg-icons";
  import type { ExamRecord, StudentRecord } from "#lib/db/schema";
  import { findVersion, versionsOf } from "#lib/exam/versions";
  import { versionSequence, type AssignMethod } from "#lib/exam/versionAssign";
  import { studentRepository } from "#lib/repositories/studentRepository";
  import { submissionRepository } from "#lib/repositories/submissionRepository";
  import { sessionStore } from "#lib/stores/session";
  import { buildSubmissionMap } from "#lib/utils/studentLookup";
  import { formatStudentName } from "#lib/utils/studentQr";

  interface Props {
    /** The Students step reloads its list after saving. */
    onDone?: () => void;
  }

  let { onDone = () => {} }: Props = $props();

  let exam = $state.raw<ExamRecord | null>(null);
  let students = $state.raw<StudentRecord[]>([]);
  /** Students who handed in a paper: the scan decided their version, so they are never changed. */
  let withPaper = $state.raw<Set<string>>(new Set());
  let chosenVersions = $state.raw<Set<string>>(new Set());
  let method = $state<AssignMethod>("alternate");
  let onlyUnassigned = $state(true);
  // Bumped by "Shuffle again", so a random split can be redrawn before saving.
  let draw = $state(0);
  let loading = $state(false);
  // Without knowing who has a paper nothing is assigned: it might change a version the scan decided.
  let readFailed = $state(false);
  let busy = $state(false);
  let error = $state("");

  let versions = $derived(exam ? versionsOf(exam) : []);
  const hasVersion = (st: StudentRecord) => !!exam && !!st.versionId && versionsOf(exam).some((v) => v.id === st.versionId);
  /** In list order: those the assignment may change. */
  let targets = $derived(students.filter((st) => !withPaper.has(st.pseudonymHmac) && !(onlyUnassigned && hasVersion(st))));
  let ordered = $derived(versions.filter((v) => chosenVersions.has(v.id)).map((v) => v.id));
  let plan = $derived.by(() => {
    // Read so "Shuffle again" draws a new split.
    if (draw < 0) return new Map<string, string>();
    const seq = versionSequence(targets.length, ordered, method);
    return new Map(targets.map((st, i) => [st.pseudonymHmac, seq[i]]));
  });
  let counts = $derived(ordered.map((id) => ({ id, label: exam ? findVersion(exam, id).label : "", count: [...plan.values()].filter((v) => v === id).length })));

  /** Opens the dialog for *target*: the groups (A–D) are preselected, retakes are opt-in; reads who has a paper (a failed read is shown, never treated as "nobody"). */
  export async function open(target: ExamRecord, list: StudentRecord[]) {
    exam = target;
    students = list;
    withPaper = new Set();
    chosenVersions = new Set(versionsOf(target).filter((v) => v.kind === "group").map((v) => v.id));
    method = "alternate";
    onlyUnassigned = list.some((st) => !st.versionId);
    error = "";
    readFailed = false;
    loading = true;
    try {
      const key = get(sessionStore).sessionKey;
      const map = await buildSubmissionMap(await submissionRepository.getByExamId(target.id, key), list);
      withPaper = new Set(list.filter((st) => map.has(st.pseudonymHmac)).map((st) => st.pseudonymHmac));
    } catch (err) {
      error = `${$t("lms.students.loadFailed")} ${err instanceof Error ? err.message : ""}`.trim();
      readFailed = true;
    } finally {
      loading = false;
    }
  }

  const toggleVersion = (id: string, on: boolean) => {
    const next = new Set(chosenVersions);
    if (on) next.add(id);
    else next.delete(id);
    chosenVersions = next;
  };

  async function assign() {
    if (!exam) return;
    busy = true;
    error = "";
    try {
      const key = get(sessionStore).sessionKey;
      // A student save replaces the whole sealed record: fresh rows, as the list passed at open may be outdated (#465); unchanged or gone students are not written.
      const fresh = await studentRepository.getByExamId(exam.id, key);
      for (const st of fresh) {
        const versionId = plan.get(st.pseudonymHmac);
        if (versionId && versionId !== st.versionId) await studentRepository.save({ ...st, versionId }, key); // NOSONAR: one row at a time
      }
      exam = null;
      onDone();
    } catch (err) {
      error = `${$t("versions.assign.failed")} ${err instanceof Error ? err.message : ""}`.trim();
      // Some rows may already be saved: the list shows the real state.
      onDone();
    } finally {
      busy = false;
    }
  }
</script>

{#if exam}
  <Modal open={true} size="medium" title={$t("versions.assign.title")} onClose={busy ? undefined : () => (exam = null)} {error}>
    <div class="flex min-w-0 flex-col gap-4">
      {#if loading}
        <div class="flex items-center gap-2 text-sm text-muted"><Spinner />{$t("sharing.share.loading")}</div>
      {:else}
        <fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" disabled={busy}>
          <legend class="mb-1 text-sm font-medium">{$t("versions.assign.which")}</legend>
          <div class="flex flex-wrap gap-x-4 gap-y-2">
            {#each versions as v (v.id)}
              <Checkbox checked={chosenVersions.has(v.id)} onChange={(on) => toggleVersion(v.id, on)} label={$t(v.kind === "retake" ? "versions.retake" : "versions.group", { label: v.label })} />
            {/each}
          </div>
        </fieldset>

        <fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" disabled={busy}>
          <legend class="mb-1 text-sm font-medium">{$t("versions.assign.how")}</legend>
          <div class="@container">
            <div class="grid grid-cols-1 gap-2 @md:grid-cols-3">
              <OptionTile compact name="assign-method" value="alternate" checked={method === "alternate"} icon={faArrowsRotate} title={$t("versions.assign.alternate")} text={$t("versions.assign.alternateText")} onchange={() => (method = "alternate")} />
              <OptionTile compact name="assign-method" value="blocks" checked={method === "blocks"} icon={faLayerGroup} title={$t("versions.assign.blocks")} text={$t("versions.assign.blocksText")} onchange={() => (method = "blocks")} />
              <OptionTile compact name="assign-method" value="random" checked={method === "random"} icon={faShuffle} title={$t("versions.assign.random")} text={$t("versions.assign.randomText")} onchange={() => (method = "random")} />
            </div>
          </div>
        </fieldset>

        <fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" disabled={busy}>
          <legend class="mb-1 text-sm font-medium">{$t("versions.assign.who")}</legend>
          <div class="@container">
            <div class="grid grid-cols-1 gap-2 @md:grid-cols-2">
              <OptionTile compact name="assign-scope" value="unassigned" checked={onlyUnassigned} icon={faUserPlus} title={$t("versions.assign.unassigned")} text={$t("versions.assign.unassignedText")} onchange={() => (onlyUnassigned = true)} />
              <OptionTile compact name="assign-scope" value="all" checked={!onlyUnassigned} icon={faUserGroup} title={$t("versions.assign.everyone")} text={$t("versions.assign.everyoneText")} onchange={() => (onlyUnassigned = false)} />
            </div>
          </div>
          {#if withPaper.size > 0}<p class="m-0 text-xs text-muted">{$t("versions.assign.withPaper", { count: withPaper.size })}</p>{/if}
        </fieldset>

        {#if ordered.length === 0}
          <Alert severity="warning">{$t("versions.assign.noVersion")}</Alert>
        {:else if targets.length === 0}
          <Alert severity="info">{$t("versions.assign.nobody")}</Alert>
        {:else}
          <div class="flex flex-wrap items-center gap-2 text-sm">
            <span class="font-medium">{$t("versions.assign.preview", { count: targets.length })}</span>
            {#each counts as c (c.id)}<Badge severity="info" size="xs">{c.label}: {c.count}</Badge>{/each}
            {#if method === "random"}<Button size="sm" variant="text" icon={faShuffle} disabled={busy} onClick={() => draw++}>{$t("versions.assign.reshuffle")}</Button>{/if}
          </div>
          <TableScroller maxHeight="max-h-64">
            <table class="data-table data-table-compact w-full">
              <tbody>
                {#each targets as st (st.pseudonymHmac)}
                  {@const next = plan.get(st.pseudonymHmac)}
                  <tr>
                    <td>{formatStudentName(st.studentName) || $t("grading.manual.roster.unnamed")}</td>
                    <td class="w-24 whitespace-nowrap text-muted">{hasVersion(st) && exam ? findVersion(exam, st.versionId).label : "–"} →</td>
                    <td class="w-16"><Badge severity="info" size="xs">{next && exam ? findVersion(exam, next).label : ""}</Badge></td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </TableScroller>
        {/if}
      {/if}
    </div>
    {#snippet footer()}
      <Button variant="outlined" severity="secondary" disabled={busy} onClick={() => (exam = null)}>{$t("common.cancel")}</Button>
      <Button icon={faLayerGroup} loading={busy} disabled={busy || loading || readFailed || ordered.length === 0 || targets.length === 0} onClick={assign}>{$t("versions.assign.apply", { count: targets.length })}</Button>
    {/snippet}
  </Modal>
{/if}
