<script lang="ts">
  /** A student's logged marks as small chips (issue #389), newest last, with a comment icon when a note carries one; `max` keeps the newest few and counts the rest; pass `flex-wrap` where the row must stay inside a narrow box (seats, #420). */
  import { faCommentDots } from "@fortawesome/free-solid-svg-icons";
  import { Icon } from "#lib/components/ui";

  interface Props {
    marks: readonly string[];
    commented: boolean;
    max: number;
    class?: string;
  }

  let { marks, commented, max, class: className = "" }: Props = $props();

  let shown = $derived(marks.slice(-max));
  let hidden = $derived(marks.length - shown.length);
</script>

{#if marks.length || commented}
  <span class="flex min-w-0 items-center gap-0.5 overflow-hidden text-xs leading-none text-muted {className}" aria-hidden="true">
    {#if hidden > 0}<span class="shrink-0 tabular-nums">+{hidden}</span>{/if}
    {#each shown as mark, i (i)}<span class="shrink-0 rounded-sm bg-surface-inset px-1 py-0.5 font-semibold text-content tabular-nums">{mark}</span>{/each}
    {#if commented}<Icon icon={faCommentDots} class="shrink-0" />{/if}
  </span>
{/if}
