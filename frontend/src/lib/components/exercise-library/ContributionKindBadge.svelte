<script lang="ts">
  import { t } from "#lib/i18n";
  import { Badge } from "#lib/components/ui";

  /** What a proposed exercise becomes at the author's: a new version, a new variant, or (exam proposals) a new exercise. */
  interface Props {
    kind: "version" | "variant" | "group";
    /** In lists: a new version is grey, not a warning. */
    subtle?: boolean;
  }

  let { kind, subtle = false }: Props = $props();

  let versionSeverity = $derived(subtle ? ("secondary" as const) : ("warning" as const));

  const KEYS = {
    version: "exercises.contributions.kindVersion",
    variant: "exercises.contributions.kindVariant",
    group: "examSharing.proposals.kindGroup",
  } as const;
</script>

<Badge severity={kind === "version" ? versionSeverity : "info"}>{$t(KEYS[kind])}</Badge>
