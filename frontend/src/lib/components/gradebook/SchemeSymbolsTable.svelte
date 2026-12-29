<script lang="ts">
  import { faPlus, faXmark } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { Button, TableScroller, TextInput } from "#lib/components/ui";
  import type { GradingScheme } from "#lib/db/schema";
  import type { TypedSymbol } from "#lib/gradebook/schemes";
  import { parseDecimal } from "#lib/utils/parseDecimal";
  import { focusRow } from "#lib/utils/rowFocus";

  /** The symbols of a grading structure (`SchemeDialog`). */
  interface Props {
    draft: GradingScheme;
    /** Each row's text as loaded (null for an added row), for renames. */
    symbolFrom: (string | null)[];
    /** Each row's texts that are no number (yet). */
    symbolTyped: TypedSymbol[];
    /** The element that says why a marked number is not accepted. */
    reasonsId: string;
    /** Grades or notes use the row's symbol, or that is not known yet: it cannot be removed. */
    locked: (i: number) => boolean;
    /** The use of the symbols is known, so a locked row can say why. */
    useKnown: boolean;
    hint: string;
  }

  let { draft = $bindable(), symbolFrom = $bindable(), symbolTyped = $bindable(), reasonsId, locked, useKnown, hint }: Props = $props();

  let root: HTMLElement | undefined = $state();
  let points = $derived(draft.participation?.calc === "points");

  function add() {
    draft.symbols = [...draft.symbols, { symbol: "", value: null }];
    symbolFrom = [...symbolFrom, null];
    symbolTyped = [...symbolTyped, {}];
    void focusRow(root, draft.symbols.length - 1);
  }

  function remove(i: number) {
    draft.symbols = draft.symbols.filter((_, j) => j !== i);
    symbolFrom = symbolFrom.filter((_, j) => j !== i);
    symbolTyped = symbolTyped.filter((_, j) => j !== i);
    void focusRow(root, i);
  }

  type Cell = keyof TypedSymbol;
  /** Blank is a valid entry (the symbol counts for nothing). */
  const isNumber = (text: string) => !text.trim() || parseDecimal(text) !== null;

  /** The text is kept while typing; a number or a blank applies at once. */
  function typeNumber(i: number, cell: Cell, text: string) {
    const ok = isNumber(text);
    symbolTyped[i][cell] = { text, bad: !ok && !!symbolTyped[i][cell]?.bad };
    if (!ok) return;
    if (cell === "value") draft.symbols[i].value = parseDecimal(text);
    else draft.symbols[i].points = parseDecimal(text) ?? undefined;
  }

  /** Leaving the field: anything but a number is marked instead of silently stored as empty. */
  function commitNumber(i: number, cell: Cell, text: string) {
    if (isNumber(text)) delete symbolTyped[i][cell];
    else symbolTyped[i][cell] = { text, bad: true };
  }
</script>

{#snippet numberCell(i: number, cell: Cell, label: string, placeholder?: string)}
  {@const typed = symbolTyped[i]?.[cell]}
  <TextInput
    value={typed?.text ?? String(draft.symbols[i]?.[cell] ?? "")}
    size="sm"
    inputmode="decimal"
    {placeholder}
    aria-label={label}
    invalid={typed?.bad}
    aria-describedby={typed?.bad ? reasonsId : undefined}
    oninput={(e: Event) => typeNumber(i, cell, (e.currentTarget as HTMLInputElement).value)}
    onchange={(e: Event) => commitNumber(i, cell, (e.currentTarget as HTMLInputElement).value)}
  />
{/snippet}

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
              {@render numberCell(i, "value", $t("gradebook.scheme.symbolValue"), $t("gradebook.scheme.noteOnly"))}
            </td>
            {#if points}
              <td>
                {@render numberCell(i, "points", $t("gradebook.scheme.symbolPoints"))}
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
