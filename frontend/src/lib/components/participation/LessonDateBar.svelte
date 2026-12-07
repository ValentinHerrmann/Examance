<script lang="ts">
  /** The sticky bar of the participation page (issue #389): the lesson date every new note gets, today unless changed (never stored, reset on every load), plus room for the page's own controls. */
  import type { Snippet } from "svelte";
  import { t } from "#lib/i18n";
  import { Badge, Button, Field, TextInput, controlCompactClass } from "#lib/components/ui";
  import { today } from "#lib/courses/courseRoster";

  interface Props {
    /** Lesson date (ISO). */
    date: string;
    /** Inline in another bar (the fullscreen seating plan): not sticky, no own border or padding. */
    inline?: boolean;
    children?: Snippet;
  }

  let { date = $bindable(), inline = false, children }: Props = $props();

  let notToday = $derived(date !== today());
</script>

<div class="flex flex-wrap items-end gap-x-2 gap-y-2 {inline ? 'min-w-0' : 'sticky top-0 z-10 -mx-3 mb-3 border-b border-line bg-surface-base px-3 py-2 xl:-mx-6 xl:px-6'}">
  <Field compact label={$t("participation.lesson.date")} class="min-w-0">
    {#snippet children({ id })}
      <TextInput {id} type="date" bind:value={date} required class="w-36 {controlCompactClass} {notToday ? 'border-warning! bg-warning/20!' : ''}" />
    {/snippet}
  </Field>
  {#if notToday}
    <div class="flex items-center gap-1">
      <Badge severity="warning" size="xs">{$t("participation.lesson.notToday")}</Badge>
      <Button variant="text" size="sm" onClick={() => (date = today())}>{$t("participation.lesson.today")}</Button>
    </div>
  {/if}
  {@render children?.()}
</div>
