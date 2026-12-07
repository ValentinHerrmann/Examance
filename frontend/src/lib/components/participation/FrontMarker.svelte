<script lang="ts">
  /** The board side of a seating grid (view and editor, issue #389). */
  import { faChalkboard } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Icon } from "#lib/components/ui";
</script>

<div class="flex items-center justify-center gap-2 rounded-md bg-surface-inset py-1 text-sm text-muted"><Icon icon={faChalkboard} />{$t("participation.seating.front")}</div>
