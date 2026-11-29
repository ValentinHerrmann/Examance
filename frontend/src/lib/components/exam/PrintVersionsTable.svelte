<script lang="ts">
  // The Print step's versions, one slim row each in the left column (issues #339, #348): its students, whether its sheets are compiled, and icon buttons to compile and preview it (downloads are in the print jobs); nothing compiles unless a button is pressed.
  import { faArrowsRotate, faCircleCheck, faCircleInfo, faEye, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, Card, Icon, Spinner } from "#lib/components/ui";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import VersionStructureNotice from "#lib/components/exam/VersionStructureNotice.svelte";
  import type { ExamRecord } from "#lib/db/schema";
  import type { StickerEntry } from "#lib/qr/stickerSheet";
  import { defaultVersion, versionsOf, type VersionContent } from "#lib/exam/versions";
  import { copyVersionOf, unplannedStudents } from "#lib/exam/versionPrint";
  import { versionReady, type VersionSheets } from "#lib/exam/versionCompile";
  import { studentsHref } from "#lib/utils/links";

  interface Props {
    examId: string;
    exam: ExamRecord;
    /** Each version's exercises, for the structure warning. */
    contents: Map<string, VersionContent> | null;
    entries: StickerEntry[] | null;
    /** Per version id; missing while it is being read. */
    statuses: ReadonlyMap<string, VersionSheets>;
    /** Whether the plan prints the solution (then it counts for "current"). */
    solution: boolean;
    /** The version shown in the preview beside the plan. */
    previewId: string;
    /** The version being compiled, or "*" while all are. */
    compiling: string | null;
    onCompile: (versionId: string) => void;
    onCompileAll: () => void;
    onShow: (versionId: string) => void;
    class?: string;
  }

  let { examId, exam, contents, entries, statuses, solution, previewId, compiling, onCompile, onCompileAll, onShow, class: className = "" }: Props = $props();

  let versions = $derived(versionsOf(exam));
  let base = $derived(defaultVersion(exam));
  // Unassigned students print as the first version; they are pointed out, not hidden.
  let counts = $derived.by(() => {
    const versionOf = copyVersionOf(exam);
    const out = new Map<string, number>();
    for (const e of entries ?? []) out.set(versionOf(e).id, (out.get(versionOf(e).id) ?? 0) + 1);
    return out;
  });
  let unassigned = $derived(entries ? unplannedStudents(entries, exam).length : 0);
  let readyCount = $derived(versions.filter((v) => versionReady(statuses.get(v.id), solution)).length);
  let busy = $derived(compiling !== null);
  // The solution counts only when the plan prints it.
  let sheetKinds = $derived<("angabe" | "loesung")[]>(solution ? ["angabe", "loesung"] : ["angabe"]);

  const statusIcon = { current: faCircleCheck, stale: faTriangleExclamation, none: faCircleInfo } as const;
  const statusClass = { current: "text-success-fg", stale: "text-warning-fg", none: "text-muted" } as const;
</script>

<Card class={className}>
  <div class="mb-2 flex flex-wrap items-center gap-x-2 gap-y-2">
    <h2 class="m-0 text-base font-semibold text-content">{$t("versions.print.table.title")}</h2>
    <InfoTip text={$t("versions.print.table.intro")} />
    <span class="text-sm text-muted">{$t("versions.print.table.summary", { ready: readyCount, count: versions.length })}</span>
    <Button class="ml-auto" size="sm" variant="outlined" icon={faArrowsRotate} loading={compiling === "*"} disabled={busy || readyCount === versions.length} onClick={onCompileAll}>{$t("versions.print.table.compileAll")}</Button>
  </div>
  <ul class="m-0 flex list-none flex-col gap-1 p-0" aria-label={$t("versions.print.table.title")}>
    {#each versions as v (v.id)}
      {@const s = statuses.get(v.id)}
      {@const shown = v.id === previewId}
      {@const current = contents?.get(v.id)}
      {@const name = $t(v.kind === "retake" ? "versions.retake" : "versions.group", { label: v.label })}
      <li class="flex min-w-0 flex-col gap-1 rounded-md border px-2 py-1 {shown ? 'border-primary bg-highlight' : 'border-line'}" data-version={v.label}>
        <div class="flex min-w-0 items-center gap-x-3">
          <div class="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
            <h3 class="m-0 text-sm font-semibold">{name}</h3>
            {#if v.datum}<span class="text-xs text-muted">{v.datum}</span>{/if}
            <span class="text-xs text-muted">{$t("versions.print.table.students", { count: counts.get(v.id) ?? 0 })}</span>
          </div>
          <div class="flex shrink-0 items-center gap-1.5">
            {#each sheetKinds as kind (kind)}
              {@const status = s?.[kind]}
              {#if status}
                <InfoTip icon={statusIcon[status]} iconClass={statusClass[status]} text={$t("versions.print.table.sheetStatus", { sheet: $t(`versions.print.table.${kind}`), status: $t(`versions.print.table.status.${status}`) })} />
              {:else}
                <Spinner class="text-sm text-muted" />
              {/if}
            {/each}
          </div>
          <div class="flex shrink-0 items-center gap-1">
            <Button iconOnly size="sm" variant="outlined" severity={versionReady(s, solution) ? "secondary" : "primary"} icon={faArrowsRotate} loading={compiling === v.id} disabled={busy} ariaLabel={$t("versions.print.table.compileOne", { name })} title={$t("versions.print.table.compileOne", { name })} onClick={() => onCompile(v.id)} />
            <Button iconOnly size="sm" variant="outlined" severity="secondary" icon={faEye} pressed={shown} disabled={shown} ariaLabel={$t("versions.print.table.showOne", { name })} title={$t("versions.print.table.showOne", { name })} onClick={() => onShow(v.id)} />
          </div>
        </div>
        {#if current && v.id !== base.id}
          <VersionStructureNotice base={contents?.get(base.id)} {current} baseLabel={base.label} label={v.label} />
        {/if}
      </li>
    {/each}
  </ul>
  {#if unassigned > 0}
    <p class="m-0 mt-2 flex items-start gap-2 text-sm text-warning-fg">
      <Icon icon={faTriangleExclamation} class="mt-0.5 w-4 shrink-0" />
      <span>{$t("versions.print.table.unassigned", { count: unassigned, label: base.label })} <a href={studentsHref(examId)} class="link">{$t("versions.print.assignInStudents")}</a></span>
    </p>
  {/if}
</Card>
