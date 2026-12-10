<script lang="ts">
  import type { ExerciseRecord } from "#lib/db/schema";
  import type { LazyEntry } from "#lib/utils/lazyMap";
  import { usageKey, type ExamUsageEntry } from "#lib/exercise-library/examUsage";
  import { getGroupRepresentative, groupExercises, groupFlags, groupIsShared, variantPoints, type ExerciseGroup } from "#lib/exercise-library/groupExercises";
  import { sectionByFlags, type ListSection } from "#lib/utils/listSections";
  import { sectionOpenState, setSectionOpen } from "#lib/stores/listSections";
  import FavoriteToggle from "#lib/components/common/FavoriteToggle.svelte";
  import type { SharedExercise, SyncStatus } from "#lib/api/exerciseSharing";
  import type { NetworkRole } from "#lib/sharing/forkNetwork";
  import ForkNetworkList from "#lib/components/forks/ForkNetworkList.svelte";
  import type { PendingForGroup } from "#lib/api/exerciseContributions";
  import { t } from "#lib/i18n";
  import {
    faPenToSquare,
    faFileCirclePlus,
    faCodeCompare,
    faRightLeft,
    faTrash,
    faClone,
    faEye,
    faEllipsisVertical,
    faShareNodes,
    faRotate,
    faLinkSlash,
    faCopy,
    faCodePullRequest,
    faCodeBranch,
    faFileZipper
  } from "@fortawesome/free-solid-svg-icons";
  import { Badge, Button, CollapsibleSection, ExpandableCard, Menu, MenuItem, actionIcons } from "#lib/components/ui";
  import ExerciseMetaBadges from "#lib/components/exercise/ExerciseMetaBadges.svelte";

  interface CommonProps {
    isLoading?: boolean;
    /** The load failed (reported by the page): show no empty state. */
    error?: boolean;
    filteredGroups?: ExerciseGroup[];
    expandedGroups?: { [groupId: string]: boolean };
    onToggleGroup: (groupId: string) => void;
    onPreview: (ex: ExerciseRecord) => void;
  }

  interface OwnProps extends CommonProps {
    mode?: "own";
    onEditGroup: (group: ExerciseGroup) => void;
    onEditExercise: (ex: ExerciseRecord) => void;
    onNewVersion: (ex: ExerciseRecord) => void;
    onDiff: (ex: ExerciseRecord) => void;
    onRegroup: (ex: ExerciseRecord) => void;
    onDelete: (ex: ExerciseRecord) => void;
    /** Keyed `${groupId}|${variantKey}`; absent = not requested yet. */
    usageMap?: Map<string, LazyEntry<ExamUsageEntry[]>>;
    onOpenVariant: (ex: ExerciseRecord) => void;
    /** A "used in exams" chip: opens the exam summary in place. */
    onOpenExam: (examId: string) => void;
    onCreateFirst: () => void;
    /** The account may share and copy (capability `exercise_sharing`). */
    sharingEnabled?: boolean;
    /** Own copied groups by group id: their state against the shared source. */
    syncStatus?: Map<string, SyncStatus>;
    onShare: (group: ExerciseGroup) => void;
    onResync: (group: ExerciseGroup) => void;
    onUnlink: (group: ExerciseGroup) => void;
    /** Propose the copy's changes to the original's author. */
    onContribute: (group: ExerciseGroup) => void;
    /** Pending proposals by own group id; the tag opens the Proposals tab for that group. */
    pendingByGroup?: Map<string, PendingForGroup>;
    onOpenProposals: (group: ExerciseGroup) => void;
    /** Raw ZIP export of the whole group. */
    onExport: (group: ExerciseGroup) => void;
    /** Copy of the group as a new private group (issue #121). */
    onDuplicate: (group: ExerciseGroup, rep: ExerciseRecord) => void;
    /** Group id of a duplicate in progress. */
    duplicatingGroupId?: string;
    /** List selection (issue #261); without `onSelect` the cards have no checkbox. */
    isSelected?: (groupId: string) => boolean;
    onSelect?: (groupId: string, on: boolean) => void;
    /** Favorite and archive (issue #252). */
    onFavorite: (group: ExerciseGroup, on: boolean) => void;
    onArchive: (group: ExerciseGroup, on: boolean) => void;
  }

  /** Other accounts' exercises (issue #65): preview and copy only. */
  interface SharedProps extends CommonProps {
    mode: "shared";
    /** Every shared row: sharer and fork network (issue #251) of each group. */
    rows?: SharedExercise[];
    onCopy: (group: ExerciseGroup) => void;
    /** Group id of a copy in progress. */
    copyingGroupId?: string;
  }

  type Props = OwnProps | SharedProps;

  let props: Props = $props();

  let own = $derived(props.mode === "shared" ? null : props);
  let shared = $derived(props.mode === "shared" ? props : null);
  let filteredGroups = $derived(props.filteredGroups ?? []);
  let expandedGroups = $derived(props.expandedGroups ?? {});
  // Own library only: Favorites (also under All), All, Archive (issue #252); the shared catalog stays one list.
  let sections = $derived(own ? sectionByFlags(filteredGroups, groupFlags) : null);
  const openKey = (section: ListSection<ExerciseGroup>) => `exercises:${section.key}`;
  const isOpen = (section: ListSection<ExerciseGroup>) => $sectionOpenState[openKey(section)] ?? section.defaultOpen;
  function sectionTitle(section: ListSection<ExerciseGroup>): string {
    if (section.kind === "favorites") return $t("common.listSections.favorites");
    return section.kind === "archive" ? $t("common.listSections.archive") : $t("common.listSections.all");
  }

  let sharedRowOf = $derived(new Map((shared?.rows ?? []).map((r) => [r.exercise.id, r])));
  const rowOf = (group: ExerciseGroup) => sharedRowOf.get(getGroupRepresentative(group).id);
  /** Filters may hide a network's original: it (or its last shared version) stays beside matching forks, so the list never calls it gone. */
  let sharedItems = $derived.by(() => {
    if (!shared) return [];
    const roots = new Set(filteredGroups.map((g) => rowOf(g)?.network?.rootId));
    const shown = new Set(filteredGroups.map((g) => g.groupId));
    const peers = groupExercises((shared.rows ?? []).map((r) => r.exercise)).filter((g) => {
      const network = rowOf(g)?.network;
      return !!network && network.role !== "fork" && roots.has(network.rootId) && !shown.has(g.groupId);
    });
    return [...filteredGroups, ...peers];
  });

  const variantPillBase =
    "rounded-xl border border-line bg-surface-sunken px-2 py-0.5 text-xs text-muted";

  const variantLabelBase = "rounded-md bg-surface-inset px-2.5 py-1 text-sm font-bold text-content";
</script>

{#snippet ownBadges(group: ExerciseGroup, o: OwnProps)}
  {@const sync = o.syncStatus?.get(group.groupId)}
  {#if groupIsShared(group)}
    <Badge severity="info" icon={faShareNodes} title={$t("exercises.sharing.sharedBadgeTitle")}>{$t("exercises.sharing.sharedBadge")}</Badge>
  {/if}
  {#if sync?.state === "update_available"}
    <Badge severity="warning" icon={faRotate}>{$t("exercises.sharing.updateBadge")}</Badge>
  {:else if sync?.state === "source_unavailable"}
    <Badge>{$t("exercises.sharing.unavailableBadge")}</Badge>
  {:else if sync}
    <Badge title={$t("exercises.sharing.linkedTitle")}>{$t("exercises.sharing.linkedBadge")}</Badge>
  {/if}
{/snippet}

{#snippet ownActions(group: ExerciseGroup, o: OwnProps)}
  {@const pending = o.pendingByGroup?.get(group.groupId)}
  <FavoriteToggle favorite={groupFlags(group).favorite} onToggle={(on) => o.onFavorite(group, on)} />
  {#if pending && (pending.incoming > 0 || pending.outgoing > 0)}
    <Button variant="outlined" severity="warning" size="sm" icon={faCodePullRequest} onClick={() => o.onOpenProposals(group)}
    >{pending.incoming > 0
      ? $t("exercises.contributions.tagIncoming", { count: pending.incoming })
      : $t("exercises.contributions.tagOutgoing")}</Button>
  {/if}
  <Button
    variant="text"
    severity="secondary"
    size="sm"
    iconOnly
    icon={faPenToSquare}
    title={$t("exercises.groupList.editGroupTitle")}
    ariaLabel={$t("exercises.groupList.editGroupAriaLabel")}
    onClick={() => o.onEditGroup(group)}
  />
{/snippet}

{#snippet usageLine(group: ExerciseGroup, vKey: string, o: OwnProps)}
  {@const used = o.usageMap?.get(usageKey(group.groupId, vKey))}
  <div class="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
    <span class="font-semibold">{$t("exercises.groupList.usedInExams")}:</span>
    {#if used === undefined || used.status === "loading"}
      <span>{$t("exercises.groupList.loadingUsage")}</span>
    {:else if used.status === "error"}
      <span class="text-danger-fg">{$t("common.loadFailedShort")}</span>
    {:else if used.value.length === 0}
      <span>{$t("exercises.groupList.notUsed")}</span>
    {:else}
      {#each used.value as exam (exam.id)}
        <button
          type="button"
          onclick={(e) => {
            e.stopPropagation();
            o.onOpenExam(exam.id);
          }}
          class="min-w-0 cursor-pointer break-words rounded-md border border-line bg-surface-sunken px-1.5 py-0.5 text-left text-accent hover:bg-highlight"
        >{exam.title}{exam.datum ? ` (${exam.datum})` : ""}</button>
      {/each}
    {/if}
  </div>
{/snippet}

{#snippet memberActions(ex: ExerciseRecord, o: OwnProps)}
  <Button
    variant="outlined"
    severity="secondary"
    size="sm"
    icon={faPenToSquare}
    title={$t("exercises.groupList.editExerciseTitle")}
    onClick={() => o.onEditExercise(ex)}
  >{$t("common.edit")}</Button>
  <Menu
    label={$t("exercises.groupList.moreActions")}
    icon={faEllipsisVertical}
    showLabel={false}
    chevron={false}
  >
    <MenuItem icon={faFileCirclePlus} onSelect={() => o.onNewVersion(ex)}>{$t("exercises.groupList.newVersionTitle")}</MenuItem>
    <MenuItem icon={faCodeCompare} onSelect={() => o.onDiff(ex)}>{$t("exercises.groupList.diffTitle")}</MenuItem>
    <MenuItem icon={faRightLeft} onSelect={() => o.onRegroup(ex)}>{$t("exercises.groupList.regroupTitle")}</MenuItem>
    <MenuItem icon={faTrash} danger onSelect={() => o.onDelete(ex)}>{$t("exercises.groupList.deleteTitle")}</MenuItem>
  </Menu>
{/snippet}

{#snippet ownFooter(group: ExerciseGroup, rep: ExerciseRecord, o: OwnProps)}
  {@const sync = o.syncStatus?.get(group.groupId)}
  {@const archived = groupFlags(group).archived}
  {@const sharingEnabled = !!o.sharingEnabled}
  <Button
    variant="outlined"
    severity="secondary"
    size="sm"
    icon={faPenToSquare}
    title={$t("exercises.groupList.editGroupTitle")}
    onClick={() => o.onEditGroup(group)}
  >{$t("exercises.groupList.editGroupButtonText")}</Button>
  <Button
    variant="outlined"
    severity="secondary"
    size="sm"
    icon={faClone}
    title={$t("exercises.groupList.createVariantTitle")}
    onClick={() => o.onOpenVariant(rep)}
  >{$t("exercises.groupList.createVariantText")}</Button>
  <Button
    variant="outlined"
    severity="secondary"
    size="sm"
    icon={faFileCirclePlus}
    title={$t("exercises.groupList.newVersionOfFirstTitle")}
    onClick={() => o.onNewVersion(rep)}
  >{$t("exercises.groupList.newVersionText")}</Button>
  <Button
    variant="outlined"
    severity="secondary"
    size="sm"
    icon={faFileZipper}
    title={$t("exercises.groupList.exportTitle")}
    onClick={() => o.onExport(group)}
  >{$t("export.button")}</Button>
  <Button
    variant="outlined"
    severity="secondary"
    size="sm"
    icon={faCopy}
    loading={o.duplicatingGroupId === group.groupId}
    disabled={!!o.duplicatingGroupId}
    title={$t("exercises.groupList.duplicateTitle")}
    onClick={() => o.onDuplicate(group, rep)}
  >{$t("common.duplicate")}</Button>
  {#if sharingEnabled || groupIsShared(group)}
    <Button
      variant="outlined"
      severity="secondary"
      size="sm"
      icon={faShareNodes}
      onClick={() => o.onShare(group)}
    >{groupIsShared(group) ? $t("exercises.sharing.stopSharing") : $t("exercises.sharing.share")}</Button>
  {/if}
  {#if sync && sharingEnabled && sync.state !== "source_unavailable"}
    <Button
      variant={sync.state === "update_available" ? "solid" : "outlined"}
      severity={sync.state === "update_available" ? "primary" : "secondary"}
      size="sm"
      icon={faRotate}
      onClick={() => o.onResync(group)}
    >{$t("exercises.sharing.resync")}</Button>
  {/if}
  {#if sync && sharingEnabled && sync.state !== "source_unavailable" && (sync.locallyModified || sync.localVariants > 0)}
    <Button
      variant="outlined"
      severity="secondary"
      size="sm"
      icon={faCodePullRequest}
      onClick={() => o.onContribute(group)}
    >{$t("exercises.contributions.propose")}</Button>
  {/if}
  {#if sync}
    <Button variant="text" severity="secondary" size="sm" icon={faLinkSlash} onClick={() => o.onUnlink(group)}
    >{$t("exercises.sharing.unlink")}</Button>
  {/if}
  <Button variant="text" severity="secondary" size="sm" icon={archived ? actionIcons.unarchive : actionIcons.archive} onClick={() => o.onArchive(group, !archived)}
  >{archived ? $t("common.listSections.unarchiveItem") : $t("common.listSections.archiveItem")}</Button>
{/snippet}

{#snippet sharedFooter(group: ExerciseGroup, sp: SharedProps)}
  {@const copying = sp.copyingGroupId ?? ""}
  <Button
    size="sm"
    icon={faCopy}
    loading={copying === group.groupId}
    disabled={!!copying && copying !== group.groupId}
    onClick={() => sp.onCopy(group)}
  >{$t("exercises.sharing.copy")}</Button>
{/snippet}

{#if props.isLoading}
  <div class="py-4 xl:p-12 text-center text-muted">{$t("exercises.groupList.loading")}</div>
{:else if filteredGroups.length === 0}
  {#if !props.error}
    <div class="flex flex-col items-center gap-4 py-4 xl:p-12 text-center text-muted">
      {#if shared}
        <p class="m-0">{$t("exercises.sharing.empty")}</p>
      {:else if own}
        <p class="m-0">{$t("exercises.groupList.empty")}</p>
        <Button onClick={own.onCreateFirst}>{$t("exercises.groupList.createFirst")}</Button>
      {/if}
    </div>
  {/if}
{:else}
  {#if sections}
    <div class="flex flex-col gap-4 xl:gap-6">
      {#each sections as section (section.key)}
        <CollapsibleSection title={sectionTitle(section)} count={section.items.length} open={isOpen(section)} onToggle={(open) => setSectionOpen(openKey(section), open)}>
          {#each section.items as group (group.groupId)}
            <!-- A favorite is listed twice; the scroll anchor stays on the All copy. -->
            {@render groupCard(group, section.kind !== "favorites")}
          {/each}
        </CollapsibleSection>
      {/each}
    </div>
  {:else}
    <ForkNetworkList items={sharedItems} networkOf={(g) => rowOf(g)?.network ?? null} keyOf={(g) => g.groupId}>
      {#snippet item(group, role)}{@render groupCard(group, true, role)}{/snippet}
    </ForkNetworkList>
  {/if}
{/if}

{#snippet groupCard(group: ExerciseGroup, anchor: boolean, role: NetworkRole | null = null)}
      {@const rep = getGroupRepresentative(group)}
      {@const variantCount = group.variants.size}
      {@const isExpanded = !!expandedGroups[group.groupId]}
      <div id={anchor ? `exercise-group-${group.groupId}` : undefined} class="scroll-mt-24">
      <ExpandableCard
        title={group.name || $t("exercises.untitled")}
        expanded={isExpanded}
        onToggle={() => props.onToggleGroup(group.groupId)}
        selected={own?.isSelected?.(group.groupId) ?? false}
        onSelect={own?.onSelect ? (on) => own?.onSelect?.(group.groupId, on) : undefined}
      >
        {#snippet badges()}
          {#if group.topicTag}
            <Badge>{group.topicTag}</Badge>
          {/if}
          {#if rep?.grade}
            <Badge severity="info">{$t("exercises.groupList.gradeBadge", { grade: rep.grade })}</Badge>
          {/if}
          {#if rep?.subject}
            <Badge severity="success">{rep.subject}</Badge>
          {/if}
          <Badge severity="primary">
            {group.variants.size > 1 && group.minPoints !== group.maxPoints
              ? $t("exercises.groupList.pointsRange", { min: group.minPoints, max: group.maxPoints })
              : $t("exercises.groupList.pointsSingle", { max: group.maxPoints })}
          </Badge>
          <ExerciseMetaBadges latex={rep?.latexBody} />
          <!-- Collapsed, the variant pills already show the variants. -->
          {#if isExpanded}
            <Badge>{variantCount !== 1 ? $t("exercises.groupList.variantCountPlural", { count: variantCount }) : $t("exercises.groupList.variantCountSingular", { count: variantCount })}</Badge>
          {/if}
          {#if shared}
            {@const row = rowOf(group)}
            <Badge severity="contrast">{$t("exercises.sharing.sharedBy", { email: row?.sharedByEmail ?? "" })}</Badge>
            {#if role === "fork"}<Badge icon={faCodeBranch}>{$t("forks.fork")}</Badge>{/if}
            {#if row?.network?.forkedFromEmail}<Badge>{$t("forks.forkedFrom", { email: row.network.forkedFromEmail })}</Badge>{/if}
          {:else if own}
            {@render ownBadges(group, own)}
          {/if}
        {/snippet}

        {#snippet actions()}
          {#if own}{@render ownActions(group, own)}{/if}
        {/snippet}

        {#snippet preview()}
          {#each group.variants.keys() as vKey}
            {@const vMembers = group.variants.get(vKey) || []}
            {@const latestVer = vMembers[0]?.version || 1}
            <span class={variantPillBase}>
              {vKey} <strong>v{latestVer}</strong>
              {#if vMembers[0]}· {$t("exercises.groupList.pointsSingle", { max: variantPoints(vMembers[0]) })}{/if}
            </span>
          {/each}
        {/snippet}

        {#snippet body()}
          {#each group.variants as [vKey, vMembers], vIdx}
            <div class="{vIdx === group.variants.size - 1 ? '' : 'mb-2 border-b border-line pb-2'}">
              <div class="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                <span class={variantLabelBase}>
                  {vKey}
                </span>
                {#if vMembers[0]}
                  <Badge severity="primary">{$t("exercises.groupList.pointsSingle", { max: variantPoints(vMembers[0]) })}</Badge>
                {/if}
                {#if own}{@render usageLine(group, vKey, own)}{/if}
              </div>

              {#each vMembers as member}
                <div class="mb-1.5 ml-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
                  <div class="flex items-center gap-2">
                    <Badge>v{member.version}</Badge>
                    {#if member.isCurrent}
                      <Badge severity="success">{$t("exercises.groupList.currentBadge")}</Badge>
                    {/if}
                  </div>
                  <div class="flex items-center gap-2">
                    <Button
                      variant="outlined"
                      severity="secondary"
                      size="sm"
                      icon={faEye}
                      onClick={() => props.onPreview(member.ex)}
                    >{$t("common.preview")}</Button>
                    {#if own}{@render memberActions(member.ex, own)}{/if}
                  </div>
                </div>
              {/each}
            </div>
          {/each}
        {/snippet}

        {#snippet footer()}
          {#if shared}
            {@render sharedFooter(group, shared)}
          {:else if own}
            {@render ownFooter(group, rep, own)}
          {/if}
        {/snippet}
      </ExpandableCard>
      </div>
{/snippet}
