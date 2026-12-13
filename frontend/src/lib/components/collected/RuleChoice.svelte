<script lang="ts">
  /** How a part counts for one absence situation of a collected grade (issue #443): the five presets as tiles, or an own rule from its three parts; each choice shows its effect on an example. */
  import { t } from "#lib/i18n";
  import { Field, OptionTile, Select, Switch } from "#lib/components/ui";
  import type { CollectedAction } from "#lib/db/schema";
  import { COLLECTED_PRESETS, PRESET_ORDER, collectedResult, presetOf, type CollectedPreset } from "#lib/gradebook/collected";

  interface Props {
    /** The situation, used as the radio group's name and heading. */
    name: string;
    title: string;
    action: CollectedAction;
    disabled?: boolean;
    onChange: (action: CollectedAction) => void;
  }

  let { name, title, action, disabled = false, onChange }: Props = $props();

  /** "Own rule" stays open while picked, even when its fields match a preset; otherwise the stored action decides (Undo included). */
  let customOpen = $state(false);
  let chosen = $derived<CollectedPreset | "custom">(customOpen ? "custom" : presetOf(action));
  const SHARES = [["full", 1], ["half", 0.5], ["none", 0]] as const;

  /** Example: a part with 3 of 4 points beside 6 of 10 elsewhere, under this rule. */
  let example = $derived.by(() => {
    const parts = [{ id: "a", title: "", date: "2026-01-02", maxPoints: 10 }, { id: "b", title: "", date: "2026-01-09", maxPoints: 4 }];
    const r = collectedResult({ parts, lessons: [], rules: { quizDay: action, lessonBefore: action } }, { parts: { a: { points: 6 }, b: { points: 3 } }, absences: ["2026-01-09"] });
    const counted = r.parts[1].maxCounted > 0 || r.parts[1].pointsCounted > 0;
    const text = $t("collected.rules.exampleResult", { achieved: r.achieved, possible: r.possible, percent: Math.round(r.percent ?? 0) });
    return counted ? text : `${$t("collected.rules.exampleDropped")}: ${text}`;
  });

  function choose(preset: CollectedPreset | "custom") {
    customOpen = preset === "custom";
    if (preset !== "custom") onChange({ ...COLLECTED_PRESETS[preset] });
  }
</script>

<fieldset class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0" {disabled}>
  <legend class="mb-2 text-base font-semibold">{title}</legend>
  <div class="grid grid-cols-1 gap-2 @md:grid-cols-2">
    {#each PRESET_ORDER as preset (preset)}
      <OptionTile compact {name} value={preset} checked={chosen === preset} title={$t(`collected.rules.presets.${preset}.title`)} text={$t(`collected.rules.presets.${preset}.text`)} onToggle={() => choose(preset)} {disabled} />
    {/each}
    <OptionTile compact {name} value="custom" checked={chosen === "custom"} title={$t("collected.rules.custom.title")} text={$t("collected.rules.custom.text")} onToggle={() => choose("custom")} {disabled} />
  </div>
  {#if chosen === "custom"}
    <div class="grid grid-cols-1 items-end gap-3 rounded-md border border-line p-3 @md:grid-cols-3">
      <Field label={$t("collected.rules.maxShare")} compact>
        {#snippet children({ id })}
          <Select {id} size="sm" value={String(action.maxShare)} {disabled} onchange={(e: Event) => onChange({ ...action, maxShare: Number((e.currentTarget as HTMLSelectElement).value) })}>
            {#each SHARES as [label, share] (label)}<option value={String(share)}>{$t(`collected.rules.shares.${label}`)}</option>{/each}
          </Select>
        {/snippet}
      </Field>
      <Switch checked={action.keepPoints} label={$t("collected.rules.keepPoints")} {disabled} onChange={(on) => onChange({ ...action, keepPoints: on })} />
      <Switch checked={action.onlyIfBetter} label={$t("collected.rules.onlyIfBetter")} {disabled} onChange={(on) => onChange({ ...action, onlyIfBetter: on })} />
    </div>
  {/if}
  <p class="m-0 text-sm text-muted">{$t("collected.rules.example", { result: example })}</p>
</fieldset>
