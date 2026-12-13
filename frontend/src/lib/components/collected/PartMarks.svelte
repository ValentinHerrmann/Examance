<script lang="ts">
  /** The status icons of one score cell of a collected grade (issue #443): absent, to check, bonus; the hint names them all. */
  import { faCircleExclamation, faStarHalfStroke, faUserSlash } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";

  interface Props {
    absent: boolean;
    check: boolean;
    bonus: boolean;
    hint: string;
  }

  let { absent, check, bonus, hint }: Props = $props();
</script>

{#if absent || check || bonus}
  <span class="inline-flex items-center gap-1" title={hint || undefined}>
    {#if check}<Icon icon={faCircleExclamation} class="text-danger-fg" />{/if}
    {#if absent}<Icon icon={faUserSlash} class="text-info-fg" />{/if}
    {#if bonus}<Icon icon={faStarHalfStroke} class="text-success-fg" />{/if}
  </span>
{/if}
