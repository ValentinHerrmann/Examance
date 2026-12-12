<script lang="ts">
  import { faEyeSlash, faPause, faPlay, faShareNodes } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { capabilitiesStore } from "#lib/stores/capabilities";
  import { Menu, MenuItem } from "#lib/components/ui";

  /** The "Sharing" header menu of the exercise library and the exams list (issues #65, #251): share everything, stop sharing everything, pause or resume. */
  interface Props {
    /** Names what "everything" is in the item labels. */
    kind?: "exercise" | "exam";
    onShareAll: () => void;
    onUnshareAll: () => void;
    onTogglePause: () => void;
    /** Nothing left to share / to stop sharing. */
    shareAllDisabled?: boolean;
    unshareAllDisabled?: boolean;
  }

  let { kind = "exercise", onShareAll, onUnshareAll, onTogglePause, shareAllDisabled = false, unshareAllDisabled = false }: Props = $props();

  let paused = $derived($capabilitiesStore?.sharingPaused === true);
  let exam = $derived(kind === "exam");
</script>

<Menu label={$t("forks.menu")} icon={faShareNodes} showLabel labelClass="hidden sm:inline" align="end">
  {#snippet children({ close })}
    <MenuItem icon={faShareNodes} disabled={shareAllDisabled} onSelect={() => { close(); onShareAll(); }}>
      {exam ? $t("examSharing.shareAll") : $t("exercises.sharing.bulk.shareAll")}
    </MenuItem>
    <MenuItem icon={faEyeSlash} disabled={unshareAllDisabled} onSelect={() => { close(); onUnshareAll(); }}>
      {exam ? $t("examSharing.unshareAll") : $t("exercises.sharing.bulk.unshareAll")}
    </MenuItem>
    <MenuItem icon={paused ? faPlay : faPause} onSelect={() => { close(); onTogglePause(); }}>
      {paused ? $t("forks.pause.resume") : $t("forks.pause.pause")}
    </MenuItem>
  {/snippet}
</Menu>
