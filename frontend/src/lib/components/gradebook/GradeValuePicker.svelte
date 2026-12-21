<script lang="ts">
  /** One mark (issue #375), made for phones in the classroom: digits 1–6 with an optional tendency, the official point groups (a group opens its exact values), the scheme's symbols, or a number field for raw points. Removing a mark is the explicit ✕; tapping the chosen value again changes nothing. */
  import { t } from "#lib/i18n";
  import { Button, TextInput } from "#lib/components/ui";
  import { actionIcons } from "#lib/components/ui/actionIcons";
  import type { GradeItemScale, GradeTendency, GradingScheme } from "#lib/db/schema";
  import { pickerModel, tendencyAllowed, type Mark } from "#lib/gradebook/scales";
  import { parseDecimal } from "#lib/utils/parseDecimal";


  interface Props {
    scale: Exclude<GradeItemScale, "course">;
    scheme: GradingScheme;
    value?: number;
    symbol?: string;
    tendency?: GradeTendency;
    maxPoints?: number;
    /** `sm`: one dense row for lists and the cell popover. */
    size?: "sm" | "lg";
    disabled?: boolean;
    /** Off where the stored mark has no tendency (criterion rows): the + and − buttons would do nothing. */
    tendencies?: boolean;
    label: string;
    /** An empty mark removes the grade; *tendencyMayFollow* is set for a bare digit while + and − are offered. A returned promise is the write: once the last one settles the picker shows the prop again. */
    onPick: (mark: Mark, tendencyMayFollow?: boolean) => void | Promise<unknown>;
  }

  let { scale, scheme, value = undefined, symbol = undefined, tendency = undefined, maxPoints = undefined, size = "lg", disabled = false, tendencies = true, label, onPick }: Props = $props();

  let model = $derived(pickerModel(scale, scheme));
  /** The shown mark follows a tap at once, so a tendency tap right after a digit acts on that digit, not on the prop that lags behind the write. */
  let shownValue = $state<number | undefined>(undefined);
  let shownTendency = $state<GradeTendency | undefined>(undefined);
  let hasMark = $derived(value !== undefined || !!symbol);
  let openGroup = $state<number | null>(null);
  let typed = $state("");
  let typedFor = $state<number | undefined>(undefined);
  let invalid = $state(false);

  const sm = $derived(size === "sm");
  const base = "cursor-pointer rounded-md border font-semibold tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-50";
  let dims = $derived(sm ? "min-h-9 min-w-9 px-2 text-sm pointer-coarse:min-h-11 pointer-coarse:min-w-11" : "min-h-12 min-w-12 px-3 text-lg");
  const tone = (on: boolean) => (on ? "border-primary bg-primary text-primary-contrast" : "border-line bg-surface-raised text-content hover:bg-surface-inset");

  let picks = 0;
  /** A failed write leaves the prop unchanged, so the optimistic mark is dropped once the latest write settles. */
  function send(...pick: Parameters<Props["onPick"]>) {
    const seq = ++picks;
    const write = onPick(...pick);
    if (!write) return;
    const resync = () => {
      if (seq !== picks) return;
      shownValue = value;
      shownTendency = tendency;
    };
    void write.then(resync, resync);
  }

  function pickDigit(digit: number) {
    if (digit !== shownValue) {
      shownValue = digit;
      shownTendency = undefined;
      send({ value: digit }, model.kind === "grades" && model.tendencies && tendencies && (tendencyAllowed(digit, "+") || tendencyAllowed(digit, "-")));
    }
  }

  function toggleTendency(next: GradeTendency) {
    if (shownValue === undefined) return;
    shownTendency = shownTendency === next ? undefined : next;
    send({ value: shownValue, tendency: shownTendency });
  }

  function pickGroup(index: number, group: number[]) {
    if (group.length === 1) {
      openGroup = null;
      if (group[0] !== value) send({ value: group[0] });
      return;
    }
    openGroup = openGroup === index ? null : index;
  }

  function pickPoints(points: number) {
    openGroup = null;
    if (points !== value) send({ value: points });
  }

  /** The chosen value on its group, else the group's range. */
  function groupLabel(group: number[]): string {
    if (value !== undefined && group.includes(value)) return String(value);
    return group.length === 1 ? String(group[0]) : `${group[0]}–${group.at(-1)}`;
  }

  function commitTyped() {
    if (typed.trim() === "") {
      invalid = false;
      if (value !== undefined) send({});
      return;
    }
    const n = parseDecimal(typed);
    invalid = n === null || n < 0 || (maxPoints !== undefined && n > maxPoints);
    if (!invalid && n !== null && n !== value) send({ value: n });
  }

  $effect.pre(() => {
    shownValue = value;
    shownTendency = tendency;
  });

  $effect.pre(() => {
    const v = value;
    if (v !== typedFor) {
      typedFor = v;
      typed = v === undefined ? "" : String(v);
    }
  });
</script>

<div role="group" aria-label={label} class="flex flex-wrap items-center {sm ? 'gap-1' : 'gap-2'}">
  {#if model.kind === "raw"}
    <TextInput
      bind:value={typed}
      size={sm ? "sm" : "md"}
      inputmode="decimal"
      class={sm ? "w-20" : "w-28 text-lg"}
      aria-label={label}
      {invalid}
      {disabled}
      onchange={commitTyped}
      onkeydown={(e: KeyboardEvent) => e.key === "Enter" && commitTyped()}
    />
    <span class="text-muted">/ {maxPoints ?? "?"}</span>
    {#if invalid}<span class="text-sm text-danger-fg">{$t("gradebook.entry.invalidPoints")}</span>{/if}
  {:else if model.kind === "grades"}
    {#each model.digits as digit (digit)}
      <button type="button" class="{base} {dims} {tone(digit === shownValue)}" aria-pressed={digit === shownValue} {disabled} onclick={() => pickDigit(digit)}>{digit}</button>
    {/each}
    {#if model.tendencies && tendencies}
      <span class="ms-1 inline-flex" role="group" aria-label={$t("gradebook.entry.tendency")}>
        {#each ["+", "-"] as const as tend (tend)}
          {@const allowed = shownValue !== undefined && tendencyAllowed(shownValue, tend)}
          <button
            type="button"
            class="{base} {dims} {tend === '+' ? 'rounded-e-none' : 'rounded-s-none border-s-0'} {tone(allowed && shownTendency === tend)}"
            aria-pressed={allowed && shownTendency === tend}
            aria-label={$t(tend === "+" ? "gradebook.entry.tendencyPlus" : "gradebook.entry.tendencyMinus")}
            disabled={disabled || !allowed}
            onclick={() => toggleTendency(tend)}>{tend === "+" ? "+" : "−"}</button
          >
        {/each}
      </span>
    {/if}
  {:else if model.kind === "points"}
    {#each model.groups as group, i (group[0])}
      {@const chosen = value !== undefined && group.includes(value)}
      <button type="button" class="{base} {dims} {tone(chosen)} {openGroup === i ? 'ring-2 ring-focus' : ''}" aria-pressed={chosen} aria-expanded={group.length > 1 ? openGroup === i : undefined} {disabled} onclick={() => pickGroup(i, group)}>{groupLabel(group)}</button>
    {/each}
    {#if openGroup !== null}
      <span class="flex basis-full gap-1" role="group" aria-label={$t("gradebook.entry.exactPoints")}>
        {#each model.groups[openGroup] as points (points)}
          <button type="button" class="{base} {dims} {tone(points === value)}" aria-pressed={points === value} {disabled} onclick={() => pickPoints(points)}>{points}</button>
        {/each}
      </span>
    {/if}
  {:else}
    {#each model.symbols as sym (sym)}
      <button type="button" class="{base} {dims} {tone(sym === symbol)}" aria-pressed={sym === symbol} {disabled} onclick={() => sym !== symbol && send({ symbol: sym })}>{sym}</button>
    {/each}
  {/if}
  {#if hasMark && model.kind !== "raw"}
    <Button iconOnly size="sm" variant="text" severity="secondary" icon={actionIcons.remove} ariaLabel={$t("gradebook.entry.clear")} title={$t("gradebook.entry.clear")} {disabled} onClick={() => send({})} />
  {/if}
</div>
