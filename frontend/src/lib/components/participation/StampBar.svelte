<script lang="ts">
  /** The sticky stamp bar of the participation page (issue #389): the current stamp (a symbol, a grade or Comment) chosen in a popover, and the lesson date, today unless changed (never stored, reset on every load). */
  import { faChevronDown, faCommentDots } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Badge, Button, Field, Popover, TextInput, controlCompactClass } from "#lib/components/ui";
  import type { GradingScheme } from "#lib/db/schema";
  import { today } from "#lib/courses/courseRoster";
  import { markText, type NoteMark, type Stamp } from "#lib/participation/notes";
  import MarkPicker from "./MarkPicker.svelte";

  interface Props {
    scheme: GradingScheme;
    stamp: Stamp;
    /** Lesson date (ISO). */
    date: string;
    disabled?: boolean;
  }

  let { scheme, stamp = $bindable(), date = $bindable(), disabled = false }: Props = $props();

  let open = $state(false);
  let notToday = $derived(date !== today());
  let label = $derived(stamp === "comment" ? $t("participation.stamp.comment") : markText(stamp, scheme));

  function pick(mark: NoteMark, tendencyMayFollow?: boolean) {
    stamp = mark.symbol || mark.value !== undefined ? mark : "comment";
    // A bare digit keeps the panel open for + or −.
    if (!tendencyMayFollow) open = false;
  }

  function pickComment() {
    stamp = "comment";
    open = false;
  }
</script>

<div class="sticky top-0 z-10 -mx-3 mb-3 flex flex-wrap items-end gap-x-2 gap-y-2 border-b border-line bg-surface-base px-3 py-2 xl:-mx-6 xl:px-6">
  <Field compact label={$t("participation.stamp.label")} class="min-w-0">
    {#snippet children({ id })}
      <Popover bind:open placement="bottom-start" panelClass="w-max max-w-full p-3">
        {#snippet trigger()}
          <Button {id} variant="outlined" severity="secondary" iconRight={faChevronDown} {disabled} ariaLabel={$t("participation.stamp.choose", { stamp: label })} onClick={() => (open = !open)}>
            <span class="max-w-32 truncate font-semibold tabular-nums">{label}</span>
          </Button>
        {/snippet}
        <div class="flex flex-col gap-3">
          <MarkPicker {scheme} mark={stamp === "comment" ? {} : stamp} onPick={pick} />
          <Button variant="outlined" severity="secondary" size="sm" icon={faCommentDots} pressed={stamp === "comment"} onClick={pickComment}>{$t("participation.stamp.comment")}</Button>
          <p class="m-0 max-w-xs text-xs text-muted">{$t("participation.stamp.hint")}</p>
        </div>
      </Popover>
    {/snippet}
  </Field>
  <Field compact label={$t("participation.stamp.date")} class="min-w-0">
    {#snippet children({ id })}
      <TextInput {id} type="date" bind:value={date} required class="w-36 {controlCompactClass} {notToday ? 'border-warning! bg-warning/20!' : ''}" />
    {/snippet}
  </Field>
  {#if notToday}
    <div class="flex items-center gap-1">
      <Badge severity="warning" size="xs">{$t("participation.stamp.notToday")}</Badge>
      <Button variant="text" size="sm" onClick={() => (date = today())}>{$t("participation.stamp.today")}</Button>
    </div>
  {/if}
</div>
