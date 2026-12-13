<script lang="ts">
  /** The status icons of one score cell of a collected grade (issue #443): absent, missing (counts as 0), bonus; the hint names them all. */
  import { faStarHalfStroke, faTriangleExclamation, faUserSlash } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";

  interface Props {
    absent: boolean;
    missing: boolean;
    bonus: boolean;
    hint: string;
  }

  let { absent, missing, bonus, hint }: Props = $props();
</script>

<span class="ms-1 inline-flex items-center gap-1 align-middle" title={hint || undefined}>
  {#if absent}<Icon icon={faUserSlash} class="text-info-fg" />{/if}
  {#if missing}<Icon icon={faTriangleExclamation} class="text-warning-fg" />{/if}
  {#if bonus}<Icon icon={faStarHalfStroke} class="text-success-fg" />{/if}
</span>
