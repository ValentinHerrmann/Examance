<script lang="ts">
  import { faPlus, faXmark } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, TableScroller, TextInput } from "#lib/components/ui";
  import type { GradingScheme } from "#lib/db/schema";
  import { parseDecimal } from "#lib/utils/parseDecimal";
  import { focusRow } from "#lib/utils/rowFocus";

  /** The symbols of a grading structure (`SchemeDialog`). */
  interface Props {
    draft: GradingScheme;
    /** Each row's text as loaded (null for an added row), for renames. */
    symbolFrom: (string | null)[];
    /** Grades or notes use the row's symbol, or that is not known yet: it cannot be removed. */
    locked: (i: number) => boolean;
    /** The use of the symbols is known, so a locked row can say why. */
    useKnown: boolean;
    hint: string;
  }

  let { draft = $bindable(), symbolFrom = $bindable(), locked, useKnown, hint }: Props = $props();

  let root: HTMLElement | undefined = $state();
  let points = $derived(draft.participation?.calc === "points");

  function add() {
    draft.symbols = [...draft.symbols, { symbol: "", value: null }];
    symbolFrom = [...symbolFrom, null];
    void focusRow(root, draft.symbols.length - 1);
  }

  function remove(i: number) {
    draft.symbols = draft.symbols.filter((_, j) => j !== i);
    symbolFrom = symbolFrom.filter((_, j) => j !== i);
    void focusRow(root, i);
  }
</script>

<section bind:this={root}>
  <h3 class="mt-0 mb-1 text-base font-semibold">{$t("gradebook.scheme.symbols")}</h3>
  <p class="mt-0 mb-2 text-sm text-muted">{hint}</p>
  <TableScroller label={$t("gradebook.scheme.symbols")}>
    <table class="data-table data-table-compact w-full max-w-md table-fixed">
      <thead>
        <tr>
          <th class="w-20">{$t("gradebook.scheme.symbol")}</th>
          <th>{$t("gradebook.scheme.symbolValue")}</th>
          {#if points}<th class="w-20">{$t("gradebook.scheme.symbolPoints")}</th>{/if}
          <th class="w-12 pointer-coarse:w-15"><span class="sr-only">{$t("gradebook.scheme.rowActions")}</span></th>
        </tr>
      </thead>
      <tbody>
        {#each draft.symbols as sym, i (i)}
          {@const remover = $t("gradebook.scheme.removeSymbol", { name: sym.symbol.trim() || $t("gradebook.scheme.row", { n: i + 1 }) })}
          <tr>
            <td><TextInput bind:value={sym.symbol} size="sm" aria-label={$t("gradebook.scheme.symbol")} invalid={!sym.symbol.trim() || draft.symbols.some((o, j) => j !== i && o.symbol.trim() === sym.symbol.trim())} /></td>
            <td>
              <TextInput
                value={sym.value === null ? "" : String(sym.value)}
                size="sm"
                inputmode="decimal"
                placeholder={$t("gradebook.scheme.noteOnly")}
                aria-label={$t("gradebook.scheme.symbolValue")}
                oninput={(e: Event) => (draft.symbols[i].value = parseDecimal((e.currentTarget as HTMLInputElement).value))}
              />
            </td>
            {#if points}
              <td>
                <TextInput
                  value={sym.points === undefined ? "" : String(sym.points)}
                  size="sm"
                  inputmode="decimal"
                  aria-label={$t("gradebook.scheme.symbolPoints")}
                  oninput={(e: Event) => (draft.symbols[i].points = parseDecimal((e.currentTarget as HTMLInputElement).value) ?? undefined)}
                />
              </td>
            {/if}
            <td class="px-0.5">
              <Button iconOnly size="sm" variant="text" severity="secondary" icon={faXmark} ariaLabel={remover} title={locked(i) && useKnown ? $t("gradebook.scheme.symbolInUse") : remover} disabled={locked(i)} onClick={() => remove(i)} />
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </TableScroller>
  <Button size="sm" variant="text" icon={faPlus} class="mt-2" data-add-row onClick={add}>{$t("gradebook.scheme.addSymbol")}</Button>
</section>
