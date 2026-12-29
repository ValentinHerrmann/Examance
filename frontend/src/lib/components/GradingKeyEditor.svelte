<script lang="ts">
  import { gradeLabelText } from '#lib/analytics/gradeLabel';
  import type { GradingKeyConfig, GradeCutoff } from '#lib/db/schema';
  import { cutoffsValid, getPresetCutoffs } from '#lib/analytics/gradingKey';
  import { t } from '#lib/i18n';
  import { fmt } from '#lib/utils/format';
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import { Button, controlClass, controlSmClass } from '#lib/components/ui';

  interface Props {
    gradingKey?: GradingKeyConfig;
    /** Where the surrounding card has no title of its own. */
    heading?: boolean;
  }

  let { gradingKey = $bindable({
    preset: 'linear_50',
    cutoffs: getPresetCutoffs('linear_50'),
  }), heading = false }: Props = $props();

  function applyPreset(preset: GradingKeyConfig['preset']) {
    gradingKey = {
      preset,
      cutoffs: getPresetCutoffs(preset),
    };
  }

  const percent = (value: number) => $fmt.number(value / 100, { style: 'percent', maximumFractionDigits: 2 });
  let valid = $derived(cutoffsValid(gradingKey.cutoffs));

  /** A committed cutoff (on change, so typing "87." is not rewritten) becomes a new key object, never a mutation of the caller's; an emptied field shows the kept value again. */
  function setCutoff(idx: number, input: HTMLInputElement) {
    const value = input.valueAsNumber;
    if (!Number.isFinite(value)) {
      input.value = String(gradingKey.cutoffs[idx].minPercentage);
      return;
    }
    gradingKey = {
      preset: 'custom',
      cutoffs: gradingKey.cutoffs.map((c: GradeCutoff, i: number) => (i === idx ? { ...c, minPercentage: value } : c)),
    };
  }

  $effect.pre(() => {
    const key = gradingKey;
    if (!key || !key.cutoffs || key.cutoffs.length === 0) {
      gradingKey = {
        preset: 'linear_50',
        cutoffs: getPresetCutoffs('linear_50'),
      };
    }
  });
</script>

<div class="@container flex min-w-0 flex-col gap-3">
  {#if heading}
    <h3 class="m-0 flex items-center gap-1 text-base font-semibold text-content">
      {$t("exam.gradingKeyEditor.heading")}
      <InfoTip text={$t("help.tips.gradingKey")} topic="examCreation" />
    </h3>
  {/if}

  <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label={$t("exam.gradingKeyEditor.presetsLabel")}>
    <Button size="sm" variant="text" severity="secondary" pressed={gradingKey.preset === 'linear_50'} onClick={() => applyPreset('linear_50')}>
      {$t("exam.gradingKeyEditor.presets.standard")}
    </Button>
    <Button size="sm" variant="text" severity="secondary" pressed={gradingKey.preset === 'linear_40'} onClick={() => applyPreset('linear_40')}>
      {$t("exam.gradingKeyEditor.presets.upperSecondary")}
    </Button>
    <Button size="sm" variant="text" severity="secondary" pressed={gradingKey.preset === 'even_split'} onClick={() => applyPreset('even_split')}>
      {$t("exam.gradingKeyEditor.presets.even")}
    </Button>
    {#if gradingKey.preset === 'custom'}
      <span class="px-2 text-xs text-muted">{$t("exam.gradingKeyEditor.custom")}</span>
    {/if}
  </div>

  <table class="data-table data-table-compact">
    <thead>
      <tr>
        <th>{$t("exam.gradingKeyEditor.columns.grade")}</th>
        <th>{$t("exam.gradingKeyEditor.columns.from")}</th>
        <!-- The range only repeats the thresholds, so a narrow panel leaves it out. -->
        <th class="hidden @sm:table-cell">{$t("exam.gradingKeyEditor.columns.range")}</th>
      </tr>
    </thead>
    <tbody>
      {#each gradingKey.cutoffs as cutoff, idx}
        <tr>
          <td>
            <span class="inline-block w-5 font-semibold tabular-nums">{cutoff.grade}</span><span class="text-muted">{gradeLabelText(cutoff.label, $t)}</span>
          </td>
          <td class="whitespace-nowrap">
            <span class="flex items-center gap-1 text-muted">
              <input
                type="number"
                aria-label={$t("exam.gradingKeyEditor.cutoffLabel", { grade: cutoff.grade })}
                min="0"
                max="100"
                step="0.01"
                class="{controlClass} {controlSmClass} max-w-24 min-w-16 text-right tabular-nums"
                value={cutoff.minPercentage}
                aria-invalid={!valid}
                onchange={(e) => setCutoff(idx, e.currentTarget)}
              />
              <span>%</span>
            </span>
          </td>
          <td class="hidden whitespace-nowrap tabular-nums text-muted @sm:table-cell">
            {percent(cutoff.minPercentage)} – {idx === 0 ? percent(100) : `< ${percent(gradingKey.cutoffs[idx - 1].minPercentage)}`}
          </td>
        </tr>
      {/each}
    </tbody>
  </table>
  {#if !valid}
    <p class="m-0 text-xs text-danger-fg" role="alert">{$t("exam.gradingKeyEditor.invalidCutoffs")}</p>
  {/if}
</div>
