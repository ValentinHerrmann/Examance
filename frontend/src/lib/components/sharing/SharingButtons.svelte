<script lang="ts">
  import { faCodePullRequest, faLinkSlash, faRotate, faShareNodes } from "@fortawesome/free-solid-svg-icons";
  import type { SyncState } from "#lib/api/exerciseSharing";
  import { t } from "#lib/i18n";
  import { Button } from "#lib/components/ui";

  /** The sharing buttons of one own item (exercise group or exam, issues #65, #251): share or stop, update from the source, propose changes back, unlink. Renders bare buttons into the caller's action row. */
  interface Props {
    /** The item is shared now: the button offers to stop. */
    shared: boolean;
    /** The account may share and copy (capability `exercise_sharing`). */
    sharingEnabled: boolean;
    /** May start sharing now (false while sharing is paused for exams); defaults to `sharingEnabled`. */
    canShare?: boolean;
    /** The item is a copy linked to a shared source. */
    isFork: boolean;
    /** State against the source; unknown while not loaded. */
    sync?: SyncState;
    /** The copy has changes the original's author could take over; needs `onPropose`. */
    proposable?: boolean;
    onShare: () => void;
    onUpdate: () => void;
    /** Without it, "Propose changes" stays hidden. */
    onPropose?: () => void;
    onUnlink: () => void;
  }

  let { shared, sharingEnabled, canShare, isFork, sync, proposable = false, onShare, onUpdate, onPropose, onUnlink }: Props = $props();

  let mayShare = $derived(canShare ?? sharingEnabled);
  let reachable = $derived(isFork && sharingEnabled && sync !== "source_unavailable");
  let updateAvailable = $derived(sync === "update_available");
</script>

{#if mayShare || shared}
  <Button variant="outlined" severity="secondary" size="sm" icon={faShareNodes} onClick={onShare}
  >{shared ? $t("forks.stopSharing") : $t("forks.share")}</Button>
{/if}
{#if reachable}
  <Button
    variant={updateAvailable ? "solid" : "outlined"}
    severity={updateAvailable ? "primary" : "secondary"}
    size="sm"
    icon={faRotate}
    onClick={onUpdate}
  >{$t("forks.update")}</Button>
{/if}
{#if reachable && proposable && onPropose}
  <Button variant="outlined" severity="secondary" size="sm" icon={faCodePullRequest} onClick={onPropose}>{$t("forks.propose")}</Button>
{/if}
{#if isFork}
  <Button variant="text" severity="secondary" size="sm" icon={faLinkSlash} onClick={onUnlink}>{$t("forks.unlink")}</Button>
{/if}
