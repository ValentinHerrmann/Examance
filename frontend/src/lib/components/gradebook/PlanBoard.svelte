<script lang="ts">
  /** The one group editor of the gradebook (issues #375, #387): groups as rows with their members as chips, dragged between rows (or picked and placed by tap or keyboard). With `schedule` it is the plan of a presentation or project: students without a group get a row each, and every row has its order, date and topic. Groups also come from and go to Artemis team files. */
  import { get } from "svelte/store";
  import { faArrowDown, faArrowUp, faEllipsisVertical, faFileExport, faFileImport, faGripVertical, faPlus, faShuffle, faSort, faUser, faUsers, faXmark } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { Button, ConfirmDialog, Icon, Menu, MenuItem, Select, TextInput, actionIcons } from "#lib/components/ui";
  import type { CourseMember } from "#lib/courses/courseRoster";
  import { ArtemisTeamsError, matchArtemisTeams, parseArtemisTeams, type ArtemisTeamsMatch, type TeamStudent } from "#lib/gradebook/artemisTeams";
  import { saveArtemisLogins } from "#lib/gradebook/gradebookData";
  import { addGroup, makeGroups, moveSlot, moveStudent, planRows, removeGroup, scheduleOrder, setSlot, shuffled, withTeams, type PlanRow, type SheetPlan } from "#lib/gradebook/sheetPlan";
  import { sessionStore } from "#lib/stores/session";
  import ArtemisExport from "./ArtemisExport.svelte";
  import PlanChip from "./PlanChip.svelte";
  import TeamImportPreview from "./TeamImportPreview.svelte";

  interface Props {
    plan: SheetPlan;
    /** The course's active students in class-list order. */
    members: readonly CourseMember[];
    onChange: (plan: SheetPlan) => void;
    /** Order, date and topic per row, and a row for every student without a group. */
    schedule?: boolean;
    /** Names the exported team file. */
    exportName?: string;
    /** The course, for the audit entry of the Artemis export. */
    courseId?: string;
    readonly?: boolean;
    /** Big type for a projector (#430, `PlanProjector`): the toolbar keeps only "Add group" and "Sort by date"; everything stays editable. */
    presentation?: boolean;
  }

  let { plan, members, onChange, schedule = false, exportName = "", courseId = "", readonly = false, presentation = false }: Props = $props();

  const STUDENT = "application/x-examance-student";
  const SLOT = "application/x-examance-slot";

  let ids = $derived(members.map((m) => m.student.id));
  let names = $derived(new Map(members.map((m) => [m.student.id, m.student.studentName ?? ""])));
  let rows = $derived(planRows(plan, ids));
  let groupRows = $derived(rows.filter((r) => r.team));
  let alone = $derived(rows.filter((r) => !r.team).map((r) => r.studentIds[0]));
  /** A chip picked for placing by tap or keyboard. */
  let picked = $state<string | null>(null);
  let dragOver = $state<string | null>(null);
  let groupSize = $state("3");
  let groupOrder = $state<"list" | "random">("list");
  let confirmGroups = $state(false);
  let fileInput: HTMLInputElement | undefined = $state();
  let preview = $state.raw<ArtemisTeamsMatch | null>(null);
  let fileError = $state("");
  let exporter: ReturnType<typeof ArtemisExport> | undefined = $state();
  /** Logins learned by an import here, before the members are loaded again. */
  let learned = $state.raw<ReadonlyMap<string, string>>(new Map());
  let students = $derived<TeamStudent[]>(members.map((m) => ({ id: m.student.id, name: m.student.studentName ?? "", login: learned.get(m.student.id) ?? m.student.artemisLogin })));

  const nameOf = (id: string) => names.get(id) ?? "";
  const change = (next: SheetPlan) => {
    picked = null;
    onChange(next);
  };
  const place = (sid: string, teamId: string | null) => change(moveStudent(plan, ids, sid, teamId));
  const rowLabel = (row: PlanRow) => row.team?.name ?? nameOf(row.studentIds[0]);

  function nextName(): string {
    const taken = new Set(plan.teams.map((team) => team.name));
    let n = plan.teams.length + 1;
    while (taken.has(translate("gradebook.teams.name", { n }))) n++;
    return translate("gradebook.teams.name", { n });
  }

  function askGroups() {
    if (plan.teams.length) confirmGroups = true;
    else buildGroups();
  }

  function buildGroups() {
    confirmGroups = false;
    const size = Number.parseInt(groupSize, 10);
    if (Number.isNaN(size) || size < 1) return;
    change(makeGroups(groupOrder === "random" ? shuffled(ids) : ids, size, (n) => translate("gradebook.teams.name", { n })));
  }

  // Drag and drop: chips onto group rows (or the lone area), rows onto rows.
  function dragStart(event: DragEvent, type: string, id: string) {
    if (!event.dataTransfer) return;
    event.dataTransfer.setData(type, id);
    event.dataTransfer.effectAllowed = "move";
  }

  function over(event: DragEvent, key: string, accepts: string[]) {
    if (readonly || !accepts.some((type) => event.dataTransfer?.types.includes(type))) return;
    event.preventDefault();
    dragOver = key;
  }

  function drop(event: DragEvent, target: { teamId: string | null; index?: number }) {
    event.preventDefault();
    dragOver = null;
    const sid = event.dataTransfer?.getData(STUDENT);
    const slot = event.dataTransfer?.getData(SLOT);
    if (sid) place(sid, target.teamId);
    else if (slot && target.index !== undefined) change(moveSlot(plan, ids, slot, target.index));
  }

  async function filePicked(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file) return;
    fileError = "";
    try {
      preview = matchArtemisTeams(parseArtemisTeams(await file.text()), students, plan.teams);
    } catch (err) {
      fileError = err instanceof ArtemisTeamsError ? $t(`gradebook.teams.artemis.problems.${err.code}`) : String(err);
    }
  }

  function applyImport() {
    if (!preview) return;
    const { teams, logins } = preview;
    preview = null;
    change(withTeams(plan, ids, teams));
    if (logins.size === 0) return;
    learned = new Map([...learned, ...logins]);
    saveArtemisLogins(members, logins, get(sessionStore).sessionKey).catch((err: unknown) => (fileError = err instanceof Error ? err.message : String(err)));
  }

  /** The heading above a row when its day differs from the row before. */
  const dayHeading = (i: number) => {
    const date = rows[i].slot.date ?? "";
    if (i > 0 && (rows[i - 1].slot.date ?? "") === date) return null;
    return date ? $fmt.date(date) : $t("gradebook.plan.undated");
  };
  let sorted = $derived(scheduleOrder(rows).every((r, i) => r === rows[i]));
  let cell = $derived(presentation ? "border-b border-line px-2 py-2 align-top" : "border-b border-line px-1.5 py-1 align-top");
  let field = $derived<"sm" | "md">(presentation ? "md" : "sm");
</script>

<div class="flex flex-col gap-3">
  {#if !readonly}
    <div class="flex flex-wrap items-center gap-2">
      <Button size={presentation ? "md" : "sm"} variant="outlined" icon={faPlus} onClick={() => change(addGroup(plan, ids, nextName()))}>{$t("gradebook.teams.add")}</Button>
      {#if !presentation}
      <div class="flex items-center gap-1">
        <span class="text-sm text-muted">{$t("gradebook.plan.makeGroups")}</span>
        <TextInput size="sm" class="w-14" inputmode="numeric" bind:value={groupSize} aria-label={$t("gradebook.plan.groupSize")} />
        <Select size="sm" class="w-32" bind:value={groupOrder} aria-label={$t("gradebook.plan.groupOrder")}>
          <option value="list">{$t("gradebook.plan.byList")}</option>
          <option value="random">{$t("gradebook.plan.random")}</option>
        </Select>
        <Button size="sm" variant="outlined" icon={faShuffle} onClick={askGroups}>{$t("gradebook.plan.build")}</Button>
      </div>
      {/if}
      {#if schedule && !sorted}
        <Button size={presentation ? "md" : "sm"} variant="text" icon={faSort} onClick={() => change({ teams: plan.teams, schedule: scheduleOrder(rows).map((r) => r.slot) })}>{$t("gradebook.plan.sortByDate")}</Button>
      {/if}
      {#if !presentation}
      <Menu label={$t("gradebook.teams.artemis.menu")} icon={faFileImport} align="end">
        {#snippet children({ close })}
          <MenuItem icon={faFileImport} onSelect={() => { close(); fileInput?.click(); }}>{$t("gradebook.teams.artemis.import")}</MenuItem>
          <MenuItem icon={faFileExport} disabled={!plan.teams.length} onSelect={() => { close(); exporter?.run(); }}>{$t("gradebook.teams.artemis.export")}</MenuItem>
        {/snippet}
      </Menu>
      <input bind:this={fileInput} type="file" accept=".json,application/json" class="hidden" onchange={filePicked} />
      {/if}
      {#if picked}<span class="{presentation ? 'text-lg' : 'text-sm'} text-accent" role="status">{$t("gradebook.plan.pickedHint", { name: nameOf(picked) })}</span>{/if}
    </div>
  {/if}
  {#if fileError}<p class="m-0 text-sm text-danger-fg" role="alert">{fileError}</p>{/if}

  <div class="min-w-0 overflow-x-auto">
    <table class="w-full border-collapse {presentation ? 'text-xl' : 'text-sm'}">
      <thead class="{presentation ? 'text-base' : 'text-xs'} text-muted">
        <tr>
          {#if schedule}<th class="w-8"><span class="sr-only">{$t("gradebook.plan.order")}</span></th>{/if}
          {#if schedule}<th class="w-8 px-1.5 text-start">{$t("gradebook.plan.number")}</th>{/if}
          <th class="{presentation ? 'w-64' : 'w-48'} px-1.5 text-start">{$t("gradebook.plan.name")}</th>
          <th class="px-1.5 text-start">{$t("gradebook.plan.members")}</th>
          {#if schedule}<th class="w-40 px-1.5 text-start">{$t("gradebook.plan.date")}</th><th class="w-[24%] px-1.5 text-start">{$t("gradebook.plan.topic")}</th>{/if}
          <th class="w-10"><span class="sr-only">{$t("gradebook.plan.rowActions")}</span></th>
        </tr>
      </thead>
      <tbody>
        {#each schedule ? rows : groupRows as row, i (row.slot.id)}
          {@const heading = schedule ? dayHeading(i) : null}
          {#if heading}
            <tr><td colspan="7" class="pt-3 pb-1 {presentation ? 'text-lg' : 'text-xs'} font-semibold tracking-wide text-muted uppercase">{heading}</td></tr>
          {/if}
          <tr
            class="{dragOver === row.slot.id ? 'bg-highlight' : ''}"
            ondragover={(e) => over(e, row.slot.id, row.team ? [STUDENT, SLOT] : [SLOT])}
            ondragleave={() => dragOver === row.slot.id && (dragOver = null)}
            ondrop={(e) => drop(e, { teamId: row.team?.id ?? null, index: i })}
          >
            {#if schedule}
              <td class="{cell} text-center text-muted">
                {#if !readonly}<span role="img" draggable="true" class="inline-block cursor-grab px-1 py-1" aria-label={$t("gradebook.plan.dragRow")} title={$t("gradebook.plan.dragRow")} ondragstart={(e) => dragStart(e, SLOT, row.slot.id)}><Icon icon={faGripVertical} /></span>{/if}
              </td>
            {/if}
            {#if schedule}
              <td class="{cell} pt-2 tabular-nums text-muted">{i + 1}</td>
            {/if}
            <td class={cell}>
              {#if row.team}
                {@const teamId = row.team.id}
                <div class="flex items-center gap-1.5">
                  <Icon icon={faUsers} class="shrink-0 text-accent" />
                  <TextInput size={field} class="min-w-0 flex-1" value={row.team.name} disabled={readonly} aria-label={$t("gradebook.teams.nameLabel")} onchange={(e: Event) => change(setSlot(plan, ids, row.slot.id, { name: (e.currentTarget as HTMLInputElement).value.trim() || nextName() }))} />
                </div>
                {#if picked && !row.team.memberIds.includes(picked)}
                  <Button size="sm" variant="text" class="mt-1" onClick={() => picked && place(picked, teamId)}>{$t("gradebook.plan.placeHere")}</Button>
                {/if}
              {:else}
                <span class="flex items-center gap-1.5 pt-1"><Icon icon={faUser} class="shrink-0 text-muted" />{$t("gradebook.plan.alone")}</span>
              {/if}
            </td>
            <td class={cell}>
              <div class="flex flex-wrap items-center gap-1">
                {#each row.studentIds as sid (sid)}
                  <span class="inline-flex items-center">
                    <PlanChip name={nameOf(sid)} picked={picked === sid} {readonly} large={presentation} onDragStart={(e) => dragStart(e, STUDENT, sid)} onPick={(on) => (picked = on ? sid : null)} />
                    {#if row.team && !readonly}
                      <button type="button" class="-ms-1 cursor-pointer rounded-full border-0 bg-transparent p-1 text-muted hover:text-content" aria-label={$t("gradebook.plan.removeMember", { name: nameOf(sid) })} onclick={() => place(sid, null)}><Icon icon={faXmark} /></button>
                    {/if}
                  </span>
                {/each}
                {#if row.team && !readonly && alone.length}
                  {@const teamId = row.team.id}
                  <Select size={field} class={presentation ? "w-56" : "w-36"} value="" aria-label={$t("gradebook.plan.addMember")} onchange={(e: Event) => { const v = (e.currentTarget as HTMLSelectElement).value; if (v) place(v, teamId); }}>
                    <option value="">{$t("gradebook.plan.addMember")}</option>
                    {#each alone as sid (sid)}<option value={sid}>{nameOf(sid)}</option>{/each}
                  </Select>
                {/if}
              </div>
            </td>
            {#if schedule}
              <td class={cell}><TextInput size={field} type="date" value={row.slot.date ?? ""} disabled={readonly} aria-label="{rowLabel(row)}: {$t('gradebook.plan.date')}" onchange={(e: Event) => change(setSlot(plan, ids, row.slot.id, { date: (e.currentTarget as HTMLInputElement).value }))} /></td>
              <td class={cell}><TextInput size={field} value={row.slot.topic ?? ""} disabled={readonly} placeholder={$t("gradebook.plan.topic")} aria-label="{rowLabel(row)}: {$t('gradebook.plan.topic')}" onchange={(e: Event) => change(setSlot(plan, ids, row.slot.id, { topic: (e.currentTarget as HTMLInputElement).value.trim() }))} /></td>
            {/if}
            <td class="{cell} text-center">
              {#if !readonly && (schedule || row.team)}
                <Menu label={$t("gradebook.plan.rowActions")} icon={faEllipsisVertical} showLabel={false} chevron={false} align="end" triggerClass="inline-flex min-h-8 min-w-8 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted hover:bg-surface-inset pointer-coarse:min-h-11 pointer-coarse:min-w-11">
                  {#snippet children({ close })}
                    {#if schedule}
                      <MenuItem icon={faArrowUp} disabled={i === 0} onSelect={() => { close(); change(moveSlot(plan, ids, row.slot.id, i - 1)); }}>{$t("rubrics.editor.moveUp")}</MenuItem>
                      <MenuItem icon={faArrowDown} disabled={i === rows.length - 1} onSelect={() => { close(); change(moveSlot(plan, ids, row.slot.id, i + 1)); }}>{$t("rubrics.editor.moveDown")}</MenuItem>
                    {/if}
                    {#if row.team}
                      <MenuItem icon={actionIcons.remove} danger onSelect={() => { close(); if (row.team) change(removeGroup(plan, ids, row.team.id)); }}>{$t("gradebook.teams.remove")}</MenuItem>
                    {/if}
                  {/snippet}
                </Menu>
              {/if}
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>

  {#if !schedule || picked}
    <!-- Students without a group; dropping a chip here takes it out of its group. -->
    <div
      role="group"
      aria-label={$t("gradebook.plan.aloneArea")}
      class="flex flex-wrap items-center gap-1 rounded-md border border-dashed p-2 {dragOver === 'alone' ? 'border-primary bg-highlight' : 'border-line'}"
      ondragover={(e) => over(e, "alone", [STUDENT])}
      ondragleave={() => dragOver === "alone" && (dragOver = null)}
      ondrop={(e) => drop(e, { teamId: null })}
    >
      <span class="me-1 text-sm text-muted">{$t("gradebook.plan.aloneArea")}</span>
      {#if schedule}
        {#if picked}<Button size="sm" variant="text" onClick={() => picked && place(picked, null)}>{$t("gradebook.plan.placeAlone")}</Button>{/if}
      {:else}
        {#each alone as sid (sid)}<PlanChip name={nameOf(sid)} picked={picked === sid} {readonly} onDragStart={(e) => dragStart(e, STUDENT, sid)} onPick={(on) => (picked = on ? sid : null)} />{/each}
        {#if alone.length === 0}<span class="text-sm text-muted">–</span>{/if}
        {#if picked && !alone.includes(picked)}<Button size="sm" variant="text" onClick={() => picked && place(picked, null)}>{$t("gradebook.plan.placeAlone")}</Button>{/if}
      {/if}
    </div>
  {/if}
</div>

{#if preview}
  <TeamImportPreview match={preview} {nameOf} onApply={applyImport} onClose={() => (preview = null)} />
{/if}
<ArtemisExport bind:this={exporter} teams={plan.teams} {students} name={exportName} {courseId} />
<ConfirmDialog
  open={confirmGroups}
  title={$t("gradebook.plan.build")}
  message={$t("gradebook.plan.replaceGroups")}
  confirmText={$t("gradebook.plan.build")}
  cancelText={$t("common.cancel")}
  onConfirm={buildGroups}
  onCancel={() => (confirmGroups = false)}
/>
