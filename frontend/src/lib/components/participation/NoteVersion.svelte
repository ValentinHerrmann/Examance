<script lang="ts">
  /** One version of a participation note in the log (issue #389): lesson date, mark and comment; struck through when deleted. */
  import type { GradingScheme, ParticipationNoteVersion } from "#lib/db/schema";
  import { markText } from "#lib/participation/notes";
  import { fmt } from "#lib/utils/format";

  interface Props {
    version: Partial<Omit<ParticipationNoteVersion, "at">>;
    scheme: GradingScheme;
    struck: boolean;
  }

  let { version, scheme, struck }: Props = $props();

  let mark = $derived(markText(version, scheme));
</script>

<div class="flex min-w-0 flex-wrap items-baseline gap-x-2 {struck ? 'text-muted line-through' : ''}">
  {#if version.date}<span class="font-semibold tabular-nums">{$fmt.date(`${version.date}T00:00`)}</span>{/if}
  {#if mark}<span class="font-semibold tabular-nums">{mark}</span>{/if}
  {#if version.comment}<span class="min-w-0 basis-full whitespace-pre-line">{version.comment}</span>{/if}
</div>
