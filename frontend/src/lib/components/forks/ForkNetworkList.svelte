<script lang="ts" generics="T">
  import type { Snippet } from "svelte";
  import { faCodeBranch } from "@fortawesome/free-solid-svg-icons";
  import { Badge, Icon } from "#lib/components/ui";
  import { t } from "#lib/i18n";
  import { groupByNetwork, type NetworkInfo } from "#lib/sharing/forkNetwork";

  /** A shared view grouped by fork network (issue #251): the original or a placeholder, its changed forks folded under it, the unchanged ones only counted. */
  interface Props {
    items: T[];
    networkOf: (item: T) => NetworkInfo | null;
    keyOf: (item: T) => string;
    /** One shared item; `role` says where it sits in its network. */
    item: Snippet<[T, "head" | "fork" | "last_shared"]>;
  }

  let { items, networkOf, keyOf, item }: Props = $props();

  const groups = $derived(groupByNetwork(items, networkOf, keyOf));
  let openRoots = $state.raw<Set<string>>(new Set());

  function toggle(rootId: string): void {
    const next = new Set(openRoots);
    if (next.has(rootId)) next.delete(rootId);
    else next.add(rootId);
    openRoots = next;
  }
</script>

<ul class="m-0 flex list-none flex-col gap-3 p-0">
  {#each groups as group (group.rootId)}
    <li class="flex min-w-0 flex-col gap-2">
      {#if group.head}
        {@render item(group.head, "head")}
      {:else}
        <div class="flex min-w-0 flex-col gap-2 rounded-lg border border-dashed border-line p-3">
          <p class="m-0 text-sm text-muted">{group.headState === "own" ? $t("forks.headOwn") : $t("forks.headUnavailable")}</p>
          {#if group.lastShared}
            <Badge size="xs">{$t("forks.lastShared")}</Badge>
            {@render item(group.lastShared, "last_shared")}
          {/if}
        </div>
      {/if}
      {#if group.forks.length > 0 || group.unchangedForks > 0}
        <div class="ml-4 flex min-w-0 flex-col gap-2 border-l-2 border-line pl-3">
          {#if group.forks.length > 0}
            <button
              type="button"
              class="flex min-h-11 cursor-pointer items-center gap-2 self-start rounded-md text-sm text-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus sm:min-h-0"
              aria-expanded={openRoots.has(group.rootId)}
              onclick={() => toggle(group.rootId)}
            >
              <Icon icon={faCodeBranch} class="w-3" />
              {openRoots.has(group.rootId) ? $t("forks.hideForks") : $t("forks.showForks", { count: group.forks.length })}
            </button>
            {#if openRoots.has(group.rootId)}
              {#each group.forks as fork (keyOf(fork))}
                {@render item(fork, "fork")}
              {/each}
            {/if}
          {/if}
          {#if group.unchangedForks > 0}
            <p class="m-0 text-xs text-muted" title={$t("forks.unchangedHint")}>{$t("forks.unchanged", { count: group.unchangedForks })}</p>
          {/if}
        </div>
      {/if}
    </li>
  {/each}
</ul>
