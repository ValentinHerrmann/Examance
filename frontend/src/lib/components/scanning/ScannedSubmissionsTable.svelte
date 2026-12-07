<script lang="ts">
  import { faArrowDownUpAcrossLine, faCodeMerge, faEraser, faEye, faPenToSquare, faRotateLeft, faScissors } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { gradeHref } from "#lib/utils/links";
  import { Button, Badge, CrossLink, Icon, Menu, MenuItem, Spinner, TableScroller, actionIcons, faCropRotate } from "#lib/components/ui";
  import { compareText } from "#lib/utils/listSort";
  import SortHeaderCell from "#lib/components/scanning/SortHeaderCell.svelte";
  interface ScannedSubmissionItem {
    id: string;
    pseudonymHmac: string;
    fallbackCode: string;
    studentName?: string;
    studentNumber?: string;
    createdAt: string;
    scanCt?: Uint8Array;
    scanIv?: Uint8Array;
    totalScore?: number;
    annotationCt?: Uint8Array;
    annotationIv?: Uint8Array;
    /** Pages tilted by 1° or more; null when not measured yet (docs/dev/omr.md "Tilted pages"). */
    tiltedPages?: number | null;
  }

  interface Props {
    examId: string;
    scannedSubmissions?: ScannedSubmissionItem[];
    /** True while the submissions list is still loading — suppresses the empty state so a slow fetch cannot look like "nothing here yet". */
    loading?: boolean;
    exportingId?: string | null;
    isGraded: (item: ScannedSubmissionItem) => boolean;
    onPreview: (item: ScannedSubmissionItem) => void;
    onExportPdf: (item: ScannedSubmissionItem) => void;
    onSplit: (item: ScannedSubmissionItem) => void;
    onRearrange: (item: ScannedSubmissionItem) => void;
    /** Merges the scan into another one or assigns it to a student. */
    onMerge: (item: ScannedSubmissionItem) => void;
    /** Turns the scan's tilted pages straight. */
    onStraighten: (item: ScannedSubmissionItem) => void;
    /** Opens the straighten dialog for every scan that may hold tilted pages. */
    onStraightenAll: (items: ScannedSubmissionItem[]) => void;
    onDeleteGrading: (item: ScannedSubmissionItem) => void;
    onDelete: (item: ScannedSubmissionItem) => void;
    onDeleteAll: () => void;
  }

  let {
    examId,
    scannedSubmissions = [],
    loading = false,
    exportingId = null,
    isGraded,
    onPreview,
    onExportPdf,
    onSplit,
    onRearrange,
    onMerge,
    onStraighten,
    onStraightenAll,
    onDeleteGrading,
    onDelete,
    onDeleteAll
  }: Props = $props();

  type SortColumn = "studentName" | "studentNumber" | "createdAt";
  let sort = $state<{ column: SortColumn; dir: "asc" | "desc" } | null>(null);

  function toggleSort(column: SortColumn) {
    sort = { column, dir: sort?.column === column && sort.dir === "asc" ? "desc" : "asc" };
  }

  // Empty names/ids go last in either direction; the source order is the tiebreak (stable sort).
  let rows = $derived.by(() => {
    if (!sort) return scannedSubmissions;
    const { column, dir } = sort;
    const sign = dir === "asc" ? 1 : -1;
    return [...scannedSubmissions].sort((a, b) => {
      const x = a[column] ?? "";
      const y = b[column] ?? "";
      if (Boolean(x) !== Boolean(y)) return x ? -1 : 1;
      const order = column === "createdAt" ? x.localeCompare(y) : compareText(x, y);
      return sign * order;
    });
  });

  const directionOf = (column: SortColumn) => (sort?.column === column ? sort.dir : null);

  // Hand-marked scans cannot be straightened (their ink would move off the writing), so they are never marked or offered.
  const straightenable = (item: ScannedSubmissionItem) => !item.annotationCt;
  // Unmeasured scans (from before the count existed) join "Straighten all", which measures them once.
  let straightenCandidates = $derived(scannedSubmissions.filter((item) => straightenable(item) && item.tiltedPages !== 0));
</script>

<div class="mt-4 xl:mt-10 min-w-0 rounded-xl border border-line bg-surface-raised p-3 xl:p-6">
  <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
    <h2 class="m-0 min-w-0 text-lg font-semibold text-content">{$t("scanning.submissionsTable.title", { count: scannedSubmissions.length })}</h2>
    {#if scannedSubmissions.length > 0}
      <div class="flex flex-wrap items-center gap-2">
        {#if straightenCandidates.length}
          <Button variant="outlined" severity="secondary" icon={faCropRotate} onClick={() => onStraightenAll(straightenCandidates)}>
            {$t("scanning.submissionsTable.straightenAll")}
          </Button>
        {/if}
        <Button severity="danger" variant="outlined" icon={actionIcons.delete} onClick={onDeleteAll}>
          {$t("scanning.submissionsTable.deleteAll")}
        </Button>
      </div>
    {/if}
  </div>
  {#if loading}
    <div class="flex flex-col items-center gap-3 py-4 xl:py-8 text-center" role="status">
      <Spinner class="text-2xl text-accent" />
      <p class="m-0 text-sm text-muted">{$t("scanning.submissionsTable.loading")}</p>
    </div>
  {:else if scannedSubmissions.length === 0}
    <p class="text-sm text-muted">{$t("scanning.submissionsTable.empty")}</p>
  {:else}
    <TableScroller label={$t("scanning.submissionsTable.title", { count: scannedSubmissions.length })}>
      <table class="data-table data-table-hover">
        <thead>
          <tr>
            <SortHeaderCell label={$t("scanning.submissionsTable.colStudentName")} direction={directionOf("studentName")} onToggle={() => toggleSort("studentName")} />
            <SortHeaderCell label={$t("scanning.submissionsTable.colStudentId")} direction={directionOf("studentNumber")} onToggle={() => toggleSort("studentNumber")} />
            <th scope="col">{$t("scanning.submissionsTable.colFallbackCode")}</th>
            <SortHeaderCell label={$t("scanning.submissionsTable.colDateIngested")} direction={directionOf("createdAt")} onToggle={() => toggleSort("createdAt")} />
            <th scope="col">{$t("scanning.submissionsTable.colAction")}</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as item}
            <tr>
              <td class="max-w-60 truncate font-semibold" title={$t("scanning.submissionsTable.submissionIdTitle", { id: item.id })}>
                <CrossLink href={gradeHref(examId, { submissionId: item.id })} class="text-content">{item.studentName || $t("scanning.submissionsTable.unmatchedStudent")}</CrossLink>
              </td>
              <td class="font-mono font-semibold text-accent" title={$t("scanning.submissionsTable.pseudonymTitle", { hash: item.pseudonymHmac })}>
                {item.studentNumber || "—"}
              </td>
              <td>
                <div class="flex items-center gap-1.5">
                  <Badge severity={item.fallbackCode.startsWith("UNMATCHED-") ? "warning" : "primary"}>
                    {item.fallbackCode}
                  </Badge>
                  {#if item.tiltedPages && straightenable(item)}
                    {@const label = $t("scanning.submissionsTable.tilted", { count: item.tiltedPages })}
                    <button
                      type="button"
                      class="relative inline-flex size-8 items-center justify-center rounded-md text-warning-fg hover:bg-surface-sunken pointer-coarse:size-11"
                      aria-label={label}
                      title={label}
                      onclick={() => onStraighten(item)}
                    >
                      <Icon icon={faCropRotate} class="text-lg" />
                      <span class="absolute -right-0.5 -top-0.5 min-w-4 rounded-full bg-warning px-1 text-center text-[0.625rem] font-semibold leading-4 text-warning-contrast">{item.tiltedPages}</span>
                    </button>
                  {/if}
                </div>
              </td>
              <td class="whitespace-nowrap text-muted">{$fmt.dateTime(item.createdAt)}</td>
              <td>
                <!-- Everyday actions as buttons, rare and destructive ones behind ⋯, so a row stays one line (issue #212). -->
                <div class="flex items-center gap-1.5 whitespace-nowrap">
                  <Button size="sm" variant="outlined" severity="secondary" icon={faEye} onClick={() => onPreview(item)}>{$t("scanning.submissionsTable.preview")}</Button>
                  <Button size="sm" icon={faPenToSquare} href={gradeHref(examId, { submissionId: item.id })}>{$t("scanning.submissionsTable.goToGrading")}</Button>
                  <Button
                    size="sm"
                    variant="outlined"
                    severity="secondary"
                    iconOnly
                    icon={actionIcons.download}
                    loading={exportingId === item.id}
                    disabled={exportingId === item.id}
                    ariaLabel={$t("scanning.submissionsTable.exportPdf")}
                    title={$t("scanning.submissionsTable.exportPdf")}
                    onClick={() => onExportPdf(item)}
                  />
                  <Menu label={$t("scanning.submissionsTable.more")} icon={actionIcons.more} align="end">
                    {#snippet children({ close })}
                      <MenuItem icon={faArrowDownUpAcrossLine} onSelect={() => { close(); onRearrange(item); }}>{$t("scanning.submissionsTable.rearrange")}</MenuItem>
                      <MenuItem icon={faRotateLeft} onSelect={() => { close(); onStraighten(item); }}>{$t("scanning.submissionsTable.straighten")}</MenuItem>
                      <MenuItem icon={faScissors} onSelect={() => { close(); onSplit(item); }}>{$t("scanning.submissionsTable.split")}</MenuItem>
                      <MenuItem icon={faCodeMerge} onSelect={() => { close(); onMerge(item); }}>{$t("scanning.merge.menu")}</MenuItem>
                      <MenuItem icon={faEraser} disabled={!isGraded(item)} onSelect={() => { close(); onDeleteGrading(item); }}>{$t("scanning.submissionsTable.deleteGrading")}</MenuItem>
                      <MenuItem icon={actionIcons.delete} danger onSelect={() => { close(); onDelete(item); }}>{$t("scanning.submissionsTable.delete")}</MenuItem>
                    {/snippet}
                  </Menu>
                </div>
              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </TableScroller>
  {/if}
</div>
