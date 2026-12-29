<script lang="ts">
  import { faPlus, faXmark } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { Button, Select, Switch, TableScroller, TextInput } from "#lib/components/ui";
  import type { GradingScheme } from "#lib/db/schema";
  import { courseYears, newTermId } from "#lib/gradebook/schemes";
  import { focusRow as focusIn } from "#lib/utils/rowFocus";

  /** The terms of a grading structure (`SchemeDialog`); removing is the dialog's, which may ask first. */
  interface Props {
    draft: GradingScheme;
    /** A term's start as typed, until it is a date again; *bad* once it was left that way. */
    typedStarts: Record<string, { text: string; bad: boolean }>;
    /** The element that says why a marked start is not accepted. */
    reasonsId: string;
    onRemove: (id: string, name: string) => void;
  }

  let { draft = $bindable(), typedStarts = $bindable(), reasonsId, onRemove }: Props = $props();

  let root: HTMLElement | undefined = $state();
  export const focusRow = (index: number) => focusIn(root, index);

  /** Derived from the terms, so it turns off once every term is back in the first year; the switch only turns it on, so no term moves silently. */
  let twoYears = $derived(courseYears(draft) > 1);

  /** The last term moves into the second school year; a lone term gets a copy there instead, so each year keeps a term. */
  function setTwoYears(on: boolean) {
    if (!on || twoYears || !draft.terms.length) return;
    const last = draft.terms[draft.terms.length - 1];
    if (draft.terms.length === 1) draft.terms = [...draft.terms, { id: newTermId(), name: translate("gradebook.scheme.defaults.term2"), start: last.start, yearOffset: 1 }];
    else last.yearOffset = 1;
    // The year average would span both school years under a "whole school year" label.
    draft.yearAverage = false;
    draft.templateId = "custom";
  }

  function setTermYear(i: number, offset: number) {
    draft.terms[i].yearOffset = offset || undefined;
    if (offset) draft.yearAverage = false;
    draft.templateId = "custom";
  }

  /** MM-DD as the German day and month ("15.02"). */
  const dayMonth = (start: string) => start.split("-").reverse().join(".");
  function parseDayMonth(text: string): string | null {
    const m = /^(\d{1,2})\.(\d{1,2})\.?$/.exec(text.trim());
    if (!m) return null;
    const [d, mo] = [Number(m[1]), Number(m[2])];
    return d >= 1 && d <= 31 && mo >= 1 && mo <= 12 ? `${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}` : null;
  }

  /** The text is kept while typing, so the field never reformats under the cursor; a date applies at once. */
  function typeStart(i: number, text: string) {
    const { id } = draft.terms[i];
    const start = parseDayMonth(text);
    typedStarts[id] = { text, bad: !start && !!typedStarts[id]?.bad };
    if (!start) return;
    draft.terms[i].start = start;
    draft.templateId = "custom";
  }

  /** Leaving the field: a date is shown in its usual form, anything else is marked instead of silently dropped. */
  function commitStart(i: number, text: string) {
    const { id } = draft.terms[i];
    if (parseDayMonth(text)) delete typedStarts[id];
    else typedStarts[id] = { text, bad: true };
  }

  function add() {
    draft.terms = [...draft.terms, { id: newTermId(), name: "", start: "08-01" }];
    draft.templateId = "custom";
    void focusRow(draft.terms.length - 1);
  }
</script>

<section bind:this={root}>
  <h3 class="mt-0 mb-1 text-base font-semibold">{$t("gradebook.scheme.terms")}</h3>
  <p class="mt-0 mb-2 text-sm text-muted">{$t("gradebook.scheme.termsHint")}</p>
  <TableScroller label={$t("gradebook.scheme.terms")}>
    <table class="data-table data-table-compact w-full max-w-2xl table-fixed">
      <thead>
        <tr>
          <th class="whitespace-normal">{$t("gradebook.scheme.termName")}</th>
          <th class="w-36 whitespace-normal">{$t("gradebook.scheme.termStart")}</th>
          <th class="w-12 pointer-coarse:w-15"><span class="sr-only">{$t("gradebook.scheme.rowActions")}</span></th>
        </tr>
      </thead>
      <tbody>
        {#each draft.terms as term, i (term.id)}
          {@const name = term.name.trim() || $t("gradebook.scheme.row", { n: i + 1 })}
          <tr>
            <td><TextInput bind:value={term.name} size="sm" aria-label={$t("gradebook.scheme.termName")} invalid={!term.name.trim()} oninput={() => (draft.templateId = "custom")} /></td>
            <td>
              <!-- The year sits under the start, so name, date and remove button still fit on a phone. -->
              <div class="flex flex-col gap-1">
                <TextInput
                  value={typedStarts[term.id]?.text ?? dayMonth(term.start)}
                  size="sm"
                  placeholder="15.02."
                  aria-label={$t("gradebook.scheme.termStart")}
                  invalid={typedStarts[term.id]?.bad}
                  aria-describedby={typedStarts[term.id]?.bad ? reasonsId : undefined}
                  oninput={(e: Event) => typeStart(i, (e.currentTarget as HTMLInputElement).value)}
                  onchange={(e: Event) => commitStart(i, (e.currentTarget as HTMLInputElement).value)}
                />
                {#if twoYears}
                  <Select size="sm" value={String(term.yearOffset ?? 0)} aria-label={$t("gradebook.scheme.termYear")} onchange={(e: Event) => setTermYear(i, Number((e.currentTarget as HTMLSelectElement).value))}>
                    <option value="0">{$t("gradebook.scheme.firstYear")}</option>
                    <option value="1">{$t("gradebook.scheme.secondYear")}</option>
                  </Select>
                {/if}
              </div>
            </td>
            <td class="px-0.5">
              <Button iconOnly size="sm" variant="text" severity="secondary" icon={faXmark} ariaLabel={$t("gradebook.scheme.removeTerm", { name })} disabled={draft.terms.length < 2} onClick={() => onRemove(term.id, term.name)} />
            </td>
          </tr>
        {/each}
      </tbody>
    </table>
  </TableScroller>
  <Button size="sm" variant="text" icon={faPlus} class="mt-2" data-add-row onClick={add}>{$t("gradebook.scheme.addTerm")}</Button>
  <div class="mt-3">
    <Switch checked={twoYears} disabled={twoYears} label={$t("gradebook.scheme.twoYears")} onChange={setTwoYears} />
    <p class="mt-1 mb-0 text-sm text-muted">{$t(twoYears ? "gradebook.scheme.twoYearsLocked" : "gradebook.scheme.twoYearsHint")}</p>
  </div>
</section>
