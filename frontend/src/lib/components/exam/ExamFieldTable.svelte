<script lang="ts">
  import { untrack } from "svelte";
  import type { ExamRecord } from "#lib/db/schema";
  import { formatExamField, orderedFields, type ExamFieldDef } from "#lib/exam/examHeaderDiff";
  import { sniffLogoMime } from "#lib/latex/logo";
  import { t } from "#lib/i18n";
  import { Checkbox, Spinner, TableScroller } from "#lib/components/ui";
  import LogoPreview from "#lib/components/logo/LogoPreview.svelte";

  type LogoLoad = () => Promise<Uint8Array | null>;

  /** The content fields an exam proposal or update changes (issue #251): one row per field with a take tick, the current and the proposed value. */
  interface Props {
    /** Changed fields by server name; unknown ones are dropped. */
    fields: string[];
    current: ExamRecord | null;
    proposed: ExamRecord | null;
    currentLabel: string;
    proposedLabel: string;
    /** Field name -> taken; absent hides the ticks (a decided proposal). */
    checked?: Record<string, boolean>;
    /** The logo row's two images, loaded when it is shown. */
    logos?: { current: LogoLoad; proposed: LogoLoad };
  }

  let { fields, current, proposed, currentLabel, proposedLabel, checked = $bindable(), logos }: Props = $props();

  let rows = $derived(orderedFields(fields));
  let logoBytes = $state.raw<{ current: Uint8Array | null; proposed: Uint8Array | null } | null>(null);
  let logoFailed = $state(false);

  const show = (def: ExamFieldDef, exam: ExamRecord | null) => formatExamField(def, exam, $t);

  async function loadLogos(load: { current: LogoLoad; proposed: LogoLoad }) {
    try {
      const [c, p] = await Promise.all([load.current(), load.proposed()]);
      logoBytes = { current: c, proposed: p };
    } catch {
      logoFailed = true;
    }
  }

  $effect.pre(() => {
    const load = logos;
    const wanted = fields.includes("logo");
    untrack(() => {
      if (load && wanted && !logoBytes) void loadLogos(load);
    });
  });
</script>

{#snippet logo(bytes: Uint8Array | null | undefined)}
  {#if logoFailed}
    –
  {:else if bytes === undefined}
    <Spinner />
  {:else if bytes === null}
    –
  {:else}
    <LogoPreview {bytes} mime={sniffLogoMime(bytes)} size="sm" />
  {/if}
{/snippet}

<TableScroller label={$t("examSharing.merge.fieldsHeading")}>
  <table class="data-table data-table-compact w-full">
    <thead>
      <tr>
        {#if checked}<th class="w-12">{$t("examSharing.merge.take")}</th>{/if}
        <th>{$t("examSharing.merge.field")}</th>
        <th>{currentLabel}</th>
        <th>{proposedLabel}</th>
      </tr>
    </thead>
    <tbody>
      {#each rows as def (def.name)}
        <tr>
          {#if checked}
            <td><Checkbox bind:checked={checked[def.name]} aria-label={$t(def.labelKey)} /></td>
          {/if}
          <th scope="row" class="border-line align-middle font-semibold whitespace-normal">{$t(def.labelKey)}</th>
          {#if def.format === "logo"}
            <td>{@render logo(logoBytes?.current)}</td>
            <td>{@render logo(logoBytes?.proposed)}</td>
          {:else}
            <td class="min-w-0 break-words whitespace-pre-line">{show(def, current)}</td>
            <td class="min-w-0 break-words whitespace-pre-line">{show(def, proposed)}</td>
          {/if}
        </tr>
      {/each}
    </tbody>
  </table>
</TableScroller>
