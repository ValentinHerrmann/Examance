<script lang="ts">
  // The Print step's versions (issues #339, #348): per version its students, whether its sheets are compiled, and the buttons to compile and preview it (downloads are in the print jobs); nothing compiles unless a button is pressed.
  import { faArrowsRotate, faCircleCheck, faCircleInfo, faEye, faTriangleExclamation } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Badge, Button, Card, Icon } from "#lib/components/ui";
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
  <div class="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
    <h2 class="m-0 text-base font-semibold text-content">{$t("versions.print.table.title")}</h2>
    <span class="text-sm text-muted">{$t("versions.print.table.summary", { ready: readyCount, count: versions.length })}</span>
    <Button class="ml-auto" size="sm" variant="outlined" icon={faArrowsRotate} loading={compiling === "*"} disabled={busy || readyCount === versions.length} onClick={onCompileAll}>{$t("versions.print.table.compileAll")}</Button>
  </div>
  <p class="m-0 mb-3 text-sm text-muted">{$t("versions.print.table.intro")}</p>
  <ul class="m-0 flex list-none flex-col gap-2 p-0" aria-label={$t("versions.print.table.title")}>
    {#each versions as v (v.id)}
      {@const s = statuses.get(v.id)}
      {@const shown = v.id === previewId}
      {@const current = contents?.get(v.id)}
      <li class="flex min-w-0 flex-col gap-2 rounded-md border p-3 {shown ? 'border-primary bg-highlight' : 'border-line'}" data-version={v.label}>
        <div class="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
          <div class="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <h3 class="m-0 text-sm font-semibold">{$t(v.kind === "retake" ? "versions.retake" : "versions.group", { label: v.label })}</h3>
            {#if v.datum}<span class="text-xs text-muted">{v.datum}</span>{/if}
            <Badge size="xs" severity="secondary">{$t("versions.print.table.students", { count: counts.get(v.id) ?? 0 })}</Badge>
            {#if shown}<Badge size="xs" severity="info">{$t("versions.print.table.inPreview")}</Badge>{/if}
          </div>
          <div class="flex flex-wrap gap-x-4 gap-y-1">
            {#each sheetKinds as kind (kind)}
              {@const status = s?.[kind]}
              <span class="inline-flex items-center gap-1.5 text-sm">
                {#if status}
                  <Icon icon={statusIcon[status]} class="w-4 shrink-0 {statusClass[status]}" />
                  <span>{$t(`versions.print.table.${kind}`)}: {$t(`versions.print.table.status.${status}`)}</span>
                {:else}
                  <span class="text-muted">{$t(`versions.print.table.${kind}`)}: …</span>
                {/if}
              </span>
            {/each}
          </div>
          <div class="ml-auto flex shrink-0 flex-wrap items-center gap-1">
            <Button size="sm" variant="outlined" severity={versionReady(s, solution) ? "secondary" : "primary"} icon={faArrowsRotate} loading={compiling === v.id} disabled={busy} onClick={() => onCompile(v.id)}>{$t("versions.print.table.compile")}</Button>
            <Button size="sm" variant="outlined" severity="secondary" icon={faEye} pressed={shown} disabled={shown} onClick={() => onShow(v.id)}>{$t("versions.print.table.show")}</Button>
          </div>
        </div>
        {#if current && v.id !== base.id}
          <VersionStructureNotice base={contents?.get(base.id)} {current} baseLabel={base.label} label={v.label} />
        {/if}
      </li>
    {/each}
  </ul>
  {#if unassigned > 0}
    <p class="m-0 mt-3 flex items-start gap-2 text-sm text-warning-fg">
      <Icon icon={faTriangleExclamation} class="mt-0.5 w-4 shrink-0" />
      <span>{$t("versions.print.table.unassigned", { count: unassigned, label: base.label })} <a href={studentsHref(examId)} class="link">{$t("versions.print.assignInStudents")}</a></span>
    </p>
  {/if}
</Card>
