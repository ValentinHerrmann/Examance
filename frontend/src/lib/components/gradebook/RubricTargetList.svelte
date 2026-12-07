<script lang="ts" module>
  import type { RubricProgress } from "#lib/gradebook/rubrics";

  export interface TargetRow {
    key: string;
    kind: "team" | "student" | "heading";
    label: string;
    /** Members sit indented below their group. */
    nested?: boolean;
    progress?: RubricProgress | null;
    result?: string;
    /** A short line beside the name, e.g. the presentation date. */
    note?: string;
    /** An AI agent's suggestion here waits for confirmation. */
    aiOpen?: boolean;
  }
</script>

<script lang="ts">
  /** Who is graded on a criterion sheet (issue #387): groups with their members below them, then the students without a group, each with its progress and result: a list (↑/↓ move through it) or a dropdown. */
  import { faCircle, faCircleCheck, faCircleHalfStroke, faRobot, faUsers } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Icon, Select } from "#lib/components/ui";
  interface Props {
    rows: readonly TargetRow[];
    current: string;
    /** `list` beside the sheet from the dialog's `@3xl` width, `select` above it below that. */
    variant: "list" | "select";
    onSelect: (key: string) => void;
    class?: string;
  }

  let { rows, current, variant, onSelect, class: className = "" }: Props = $props();

  let list: HTMLUListElement | undefined = $state();
  let choices = $derived(rows.filter((r) => r.kind !== "heading"));
  const ICON = { done: faCircleCheck, partly: faCircleHalfStroke, open: faCircle } as const;
  const TONE = { done: "text-success-fg", partly: "text-warning-fg", open: "text-line-strong" } as const;

  function move(event: KeyboardEvent) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const at = choices.findIndex((r) => r.key === current);
    const next = choices[at + (event.key === "ArrowDown" ? 1 : -1)];
    if (!next) return;
    onSelect(next.key);
    list?.querySelector<HTMLButtonElement>(`[data-key="${CSS.escape(next.key)}"]`)?.focus();
  }
</script>

<div class={className}>
  {#if variant === "select"}
    <Select value={current} aria-label={$t("gradebook.rubric.who")} onchange={(e: Event) => onSelect((e.currentTarget as HTMLSelectElement).value)}>
      {#each rows as row (row.key)}
        {#if row.kind === "heading"}
          <option disabled value="">{row.label}</option>
        {:else}
          <option value={row.key}>{row.nested ? "\u00a0\u00a0\u00a0" : ""}{row.label}{row.note ? " · " + row.note : ""}{row.progress ? " · " + $t(`gradebook.rubric.progress.${row.progress}`) : ""}{row.aiOpen ? " · " + $t("gradebook.rubric.aiOpen") : ""}</option>
        {/if}
      {/each}
    </Select>
  {:else}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <ul bind:this={list} class="m-0 flex list-none flex-col gap-0.5 p-0" aria-label={$t("gradebook.rubric.who")} onkeydown={move}>
      {#each rows as row (row.key)}
        {#if row.kind === "heading"}
          <li class="mt-3 px-2 text-xs font-semibold tracking-wide text-muted uppercase first:mt-0">{row.label}</li>
        {:else}
          <li>
            <button
              type="button"
              data-key={row.key}
              aria-current={row.key === current ? "true" : undefined}
              class="flex w-full cursor-pointer items-center gap-2 rounded-md border-0 px-2 py-1.5 text-start text-sm text-content {row.nested ? 'ps-7' : ''} {row.key === current ? 'bg-highlight font-semibold' : 'bg-transparent hover:bg-surface-inset'}"
              onclick={() => onSelect(row.key)}
            >
              {#if row.kind === "team"}<Icon icon={faUsers} class="shrink-0 text-accent" />{/if}
              <span class="min-w-0 flex-1 truncate {row.kind === 'team' ? 'font-semibold' : ''}">{row.label}</span>
              {#if row.note}<span class="shrink-0 text-xs text-muted">{row.note}</span>{/if}
              {#if row.result}<span class="shrink-0 tabular-nums text-muted">{row.result}</span>{/if}
              {#if row.aiOpen}<Icon icon={faRobot} class="shrink-0 text-warning-fg" label={$t("gradebook.rubric.aiOpen")} />{/if}
              {#if row.progress}<Icon icon={ICON[row.progress]} class="shrink-0 {TONE[row.progress]}" label={$t(`gradebook.rubric.progress.${row.progress}`)} />{/if}
            </button>
          </li>
        {/if}
      {/each}
    </ul>
  {/if}
</div>
