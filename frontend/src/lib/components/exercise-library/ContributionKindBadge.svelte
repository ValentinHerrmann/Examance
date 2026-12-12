<script lang="ts">
  import { t } from "#lib/i18n";
  import { Badge } from "#lib/components/ui";

  /** What a proposed exercise becomes at the author's: a new version, a new variant, or (exam proposals) a new exercise or a removal. */
  interface Props {
    kind: "version" | "variant" | "group" | "removed";
    /** In lists: a new version is grey, not a warning. */
    subtle?: boolean;
  }

  let { kind, subtle = false }: Props = $props();

  let versionSeverity = $derived(subtle ? ("secondary" as const) : ("warning" as const));

  const KEYS = {
    version: "exercises.contributions.kindVersion",
    variant: "exercises.contributions.kindVariant",
    group: "examSharing.proposals.kindGroup",
    removed: "examSharing.proposals.kindRemoved",
  } as const;
  const SEVERITY = { variant: "info", group: "info", removed: "danger" } as const;
</script>

<Badge severity={kind === "version" ? versionSeverity : SEVERITY[kind]}>{$t(KEYS[kind])}</Badge>
