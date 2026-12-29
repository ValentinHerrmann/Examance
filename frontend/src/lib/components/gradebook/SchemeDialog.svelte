<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** The course's grading structure (issue #375): a template, the scale, categories with weights, terms and symbol values. `focus="participation"` shows only the symbols (sign → grade) and how participation suggests a grade, for the participation tab (issue #389). A multi-row form, so it keeps a Save button. */
  import { onMount } from "svelte";
  import { t, translate } from "#lib/i18n";
  import SchemeCategoriesTable from "./SchemeCategoriesTable.svelte";
  import SchemeSymbolsTable from "./SchemeSymbolsTable.svelte";
  import SchemeTermsTable from "./SchemeTermsTable.svelte";
  import SchemeThresholdsTable from "./SchemeThresholdsTable.svelte";
  import { Button, ConfirmDialog, Field, Modal, OptionTile, Radio, Select, Switch, TextInput } from "#lib/components/ui";
  import type { CourseRecord, CourseScale, GradingScheme } from "#lib/db/schema";
  import { SCHEME_TEMPLATES, applyTemplate, courseStartYear, courseYears, defaultCategory, itemsCountedIn, orderedTerms, replacesOwnCategories, replacesOwnTerms, schemeFromTemplate, schemeProblems, symbolRenames, withScale, type SchemeLabel, type SchemeTemplateId, type TypedSymbol, type TypedText } from "#lib/gradebook/schemes";
  import { gradesToConvert, renameSymbols, saveScheme, symbolsInUse, type GradebookData } from "#lib/gradebook/gradebookData";
  import { parseDecimal } from "#lib/utils/parseDecimal";
  import { createDirtyClose } from "#lib/utils/dirtyClose.svelte";
  import { riskThresholdOf } from "#lib/gradebook/insights";
  import { inScaleRange } from "#lib/gradebook/scales";

  interface Props {
    course: CourseRecord;
    key: CryptoKey | null;
    /** The course's grades, converted when the scale changes. */
    gradebook?: Pick<GradebookData, "items" | "stored" | "entries">;
    /** Only the participation part: symbols and the suggestion. */
    focus?: "participation";
    /** *renamed*: grades or notes were rewritten to renamed symbols, so loaded copies are stale. */
    onSaved: (course: CourseRecord, renamed: boolean) => void;
    onClose: () => void;
  }

  let { course, key, gradebook = undefined, focus = undefined, onSaved, onClose }: Props = $props();

  const label: SchemeLabel = (k) => translate(`gradebook.scheme.defaults.${k}`);
  const initial = (): GradingScheme => structuredClone(course.gradingScheme ?? schemeFromTemplate("bavaria_sek1", label));

  // Local edit buffer: deep state for the form, snapshotted on save.
  let draft = $state<GradingScheme>(initial());
  let busy = $state(false);
  let error = $state("");
  /** Each symbol row's text as loaded (null for an added row): a changed text is a rename, saved onto the grades and notes. */
  let symbolFrom = $state<(string | null)[]>(initial().symbols.map((s) => s.symbol));
  /** Symbols that grades or notes use (null while loading): those cannot be deleted. */
  let inUse = $state.raw<Set<string> | null>(null);

  /** A term's start as typed, until it is a date again; *bad* once it was left that way. */
  let typedStarts = $state<Record<string, TypedText>>({});
  /** Each symbol row's value or points as typed, while they are no number. */
  let symbolTyped = $state<TypedSymbol[]>(initial().symbols.map(() => ({})));

  const signature = () => JSON.stringify($state.snapshot([draft, typedStarts, symbolTyped]));
  const loaded = JSON.stringify([initial(), {}, initial().symbols.map(() => ({}))]);
  /** Escape, X and "Abbrechen" ask before edits are lost. */
  const dirty = createDirtyClose({ isDirty: () => signature() !== loaded, onClose: () => onClose() });
  /** A save writes grades and the course, so nothing closes the dialog meanwhile. */
  const requestClose = () => {
    if (!busy) dirty.request();
  };

  onMount(() => {
    if (!course.gradingScheme) {
      inUse = new Set();
      return;
    }
    symbolsInUse(course.id, key).then(
      (used) => (inUse = used),
      (err) => (error = translate("gradebook.scheme.symbolUseFailed", { message: errorText(err) }))
    );
  });

  const symbolLocked = (i: number): boolean => !inUse || (!!symbolFrom[i] && inUse.has(symbolFrom[i] ?? ""));

  /** The template waiting for the go-ahead to replace what the teacher made. */
  let pendingTemplate = $state.raw<{ id: SchemeTemplateId; years: number; part: "categories" | "terms" | "both" } | null>(null);

  /** What template *id* would replace of the teacher's own; null applies it without asking. */
  function ownPart(id: SchemeTemplateId): "categories" | "terms" | "both" | null {
    const categories = replacesOwnCategories(draft, id, label);
    const terms = replacesOwnTerms(draft, id, label);
    if (categories && terms) return "both";
    if (categories) return "categories";
    return terms ? "terms" : null;
  }

  function askTemplate(id: SchemeTemplateId) {
    const part = ownPart(id);
    if (part) pendingTemplate = { id, part, years: courseYears(schemeFromTemplate(id, label)) };
  }

  function useTemplate(id: SchemeTemplateId) {
    pendingTemplate = null;
    draft = applyTemplate($state.snapshot(draft) as GradingScheme, id, label);
    typedStarts = {};
  }

  let twoYears = $derived(courseYears(draft) > 1);

  function setScale(scale: CourseScale) {
    draft = { ...withScale($state.snapshot(draft), scale), templateId: "custom" };
  }

  let badTerms = $derived(focus ? [] : draft.terms.map((term, i) => ({ term, i })).filter(({ term }) => typedStarts[term.id]?.bad));

  let badNumbers = $derived(
    draft.symbols.flatMap((sym, i) =>
      (["value", "points"] as const)
        // The points column shows only while participation adds up points.
        .filter((cell) => symbolTyped[i]?.[cell]?.bad && (cell === "value" || draft.participation?.calc === "points"))
        .map((cell) => ({ i, cell, name: sym.symbol.trim() }))
    )
  );

  let calc = $derived(draft.participation?.calc ?? "mean");

  function setCalc(next: "mean" | "points") {
    draft.participation = { ...draft.participation, calc: next };
  }

  function setDirectGrades(on: boolean) {
    draft.participation = { ...draft.participation, calc, grades: on || undefined };
  }

  /** Empty goes back to the default; text that is no number to the stored value. */
  function setRiskThreshold(input: HTMLInputElement) {
    if (!input.value.trim()) {
      draft.riskThreshold = undefined;
      return;
    }
    const n = parseDecimal(input.value);
    if (n === null) input.value = draft.riskThreshold === undefined ? "" : String(draft.riskThreshold);
    else draft.riskThreshold = n;
  }

  let problems = $derived(schemeProblems(draft, focus));
  let invalid = $derived(problems.length > 0 || badTerms.length > 0 || badNumbers.length > 0);
  const reasonsId = $props.id();
  /** The allowed range of step grades and the risk threshold, shown when a value leaves it (#467). */
  let rangeText = $derived($t(draft.scale === "points15" ? "gradebook.scheme.rangePoints" : "gradebook.scheme.rangeGrades"));
  let riskOutOfRange = $derived(draft.riskThreshold !== undefined && !inScaleRange(draft.riskThreshold, draft.scale));

  let confirmConvert = $state(0);

  /** A category or term whose removal moves stored grades; asked before it leaves the draft (#467). */
  let pendingRemoval = $state.raw<{ kind: "category" | "term"; id: string; name: string; count: number } | null>(null);

  function removeEntry(kind: "category" | "term", id: string, name: string) {
    const count = gradebook ? itemsCountedIn(kind, id, gradebook.items, course.gradingScheme, courseStartYear(course)) : 0;
    if (count > 0) pendingRemoval = { kind, id, name, count };
    else dropEntry(kind, id);
  }

  let removalMessage = $derived.by(() => {
    if (!pendingRemoval) return "";
    const { kind, id, count, name } = pendingRemoval;
    if (kind === "term") return $t("gradebook.scheme.removeTermBody", { count, name });
    // Where the grades go once it is gone: the defaults of the remaining categories.
    const rest = { categories: draft.categories.filter((c) => c.id !== id) };
    const nameOf = (cid: string | undefined) => rest.categories.find((c) => c.id === cid)?.name ?? "";
    return $t("gradebook.scheme.removeCategoryBody", { count, name, exams: nameOf(defaultCategory("exam", rest)), others: nameOf(defaultCategory("other", rest)) });
  });

  let categoriesTable = $state<ReturnType<typeof SchemeCategoriesTable>>();
  let termsTable = $state<ReturnType<typeof SchemeTermsTable>>();

  function dropEntry(kind: "category" | "term", id: string) {
    pendingRemoval = null;
    const table = kind === "category" ? categoriesTable : termsTable;
    const index = (kind === "category" ? draft.categories : draft.terms).findIndex((x) => x.id === id);
    if (kind === "category") draft.categories = draft.categories.filter((c) => c.id !== id);
    else draft.terms = draft.terms.filter((x) => x.id !== id);
    draft.templateId = "custom";
    void table?.focusRow(index);
  }

  /** A new scale converts the entered grades, so it asks first. */
  function requestSave() {
    const count = gradebook && course.gradingScheme && course.gradingScheme.scale !== draft.scale ? gradesToConvert(gradebook) : 0;
    if (count > 0) confirmConvert = count;
    else void save();
  }

  async function save() {
    confirmConvert = 0;
    busy = true;
    error = "";
    try {
      const next = $state.snapshot(draft) as GradingScheme;
      next.symbols = next.symbols.map((s) => ({ ...s, symbol: s.symbol.trim() }));
      // Stored in course order, so every list of the terms reads first to last.
      next.terms = orderedTerms(next.terms);
      if (courseYears(next) > 1) next.yearAverage = false;
      const renames = symbolRenames(symbolFrom, next.symbols);
      await renameSymbols(course.id, renames, key);
      const saved = await saveScheme(course, next, key, gradebook);
      symbolFrom = next.symbols.map((s) => s.symbol);
      onSaved(saved, renames.size > 0);
    } catch (err) {
      error = errorText(err);
    } finally {
      busy = false;
    }
  }
</script>

<Modal open title={focus ? $t("participation.symbols.title") : $t("gradebook.scheme.title")} size={focus ? "medium" : "large"} onClose={requestClose} closeOnEscape={!busy} closing={busy} focusField={false} {error}>
  <div class="flex flex-col gap-6">
    {#if !focus}
      <section>
        <h3 class="mt-0 mb-2 text-base font-semibold">{$t("gradebook.scheme.template")}</h3>
        <div class="grid grid-cols-1 gap-2 @md:grid-cols-2">
          {#each SCHEME_TEMPLATES as id (id)}
            <OptionTile
              name="scheme-template"
              value={id}
              compact
              checked={draft.templateId === id}
              title={$t(`gradebook.scheme.templates.${id}.title`)}
              text={$t(`gradebook.scheme.templates.${id}.text`)}
              onToggle={() => useTemplate(id)}
              onRequest={ownPart(id) ? () => askTemplate(id) : undefined}
            />
          {/each}
        </div>
        {#if draft.templateId === "custom"}<p class="mt-2 mb-0 text-sm text-muted">{$t("gradebook.scheme.custom")}</p>{/if}
      </section>

      <section class="grid grid-cols-1 gap-4 @md:grid-cols-2">
        <Field label={$t("gradebook.scheme.scale")}>
          {#snippet children({ id })}
            <Select {id} value={draft.scale} onchange={(e: Event) => setScale((e.currentTarget as HTMLSelectElement).value as CourseScale)}>
              <option value="grades">{$t("gradebook.scale.grades")}</option>
              <option value="points15">{$t("gradebook.scale.points15")}</option>
            </Select>
          {/snippet}
        </Field>
        <div class="flex flex-col gap-3 pt-6">
          {#if draft.scale === "grades"}
            <Switch bind:checked={draft.tendencies} label={$t("gradebook.scheme.tendencies")} onChange={() => (draft.templateId = "custom")} />
          {/if}
          {#if !twoYears}
            <Switch bind:checked={draft.yearAverage} label={$t("gradebook.scheme.yearAverage")} onChange={() => (draft.templateId = "custom")} />
          {/if}
        </div>
        <Field label={$t("gradebook.scheme.riskThreshold")} hint={$t(draft.scale === "points15" ? "gradebook.scheme.riskHintPoints" : "gradebook.scheme.riskHintGrades")} error={riskOutOfRange ? rangeText : undefined}>
          {#snippet children({ id })}
            <TextInput {id} value={draft.riskThreshold === undefined ? "" : String(draft.riskThreshold)} placeholder={String(riskThresholdOf(draft))} inputmode="decimal" class="w-28" invalid={riskOutOfRange} onchange={(e: Event) => setRiskThreshold(e.currentTarget as HTMLInputElement)} />
          {/snippet}
        </Field>
      </section>

      <SchemeCategoriesTable bind:this={categoriesTable} bind:draft onRemove={(id, name) => removeEntry("category", id, name)} />
      <SchemeTermsTable bind:this={termsTable} bind:draft bind:typedStarts {reasonsId} onRemove={(id, name) => removeEntry("term", id, name)} />
    {/if}

    <SchemeSymbolsTable bind:draft bind:symbolFrom bind:symbolTyped {reasonsId} locked={symbolLocked} useKnown={!!inUse} hint={focus ? $t("participation.symbols.hint") : $t("gradebook.scheme.symbolsHint")} />

    <section>
      <h3 class="mt-0 mb-1 text-base font-semibold">{$t("gradebook.scheme.participationTitle")}</h3>
      <p class="mt-0 mb-2 text-sm text-muted">{$t("gradebook.scheme.participationHint")}</p>
      <div class="flex flex-wrap gap-4" role="radiogroup" aria-label={$t("gradebook.scheme.calc")}>
        <Radio name="participation-calc" value="mean" group={calc} label={$t("gradebook.scheme.calcMean")} onchange={() => setCalc("mean")} />
        <Radio name="participation-calc" value="points" group={calc} label={$t("gradebook.scheme.calcPoints")} onchange={() => setCalc("points")} />
      </div>
      <div class="mt-4">
        <Switch checked={!!draft.participation?.grades} label={$t("gradebook.scheme.directGrades")} onChange={setDirectGrades} />
        <p class="mt-1 mb-0 text-sm text-muted">{$t("gradebook.scheme.directGradesHint")}</p>
      </div>
      {#if calc === "points"}
        <SchemeThresholdsTable bind:draft {rangeText} />
      {/if}
    </section>
  </div>
  {#snippet footer()}
    <!-- In the footer, so a greyed-out Save has its reason in view wherever the form is scrolled. -->
    <div id={reasonsId} role="status" class={invalid ? "w-full text-sm text-danger-fg @lg:w-auto @lg:flex-1" : "sr-only"}>
      {#each problems as problem (problem)}
        <p class="m-0">{$t(`gradebook.scheme.problems.${problem}`)}</p>
      {/each}
      {#each badTerms as { term, i } (term.id)}
        <p class="m-0">{$t("gradebook.scheme.problems.termStart", { name: term.name.trim() || $t("gradebook.scheme.row", { n: i + 1 }) })}</p>
      {/each}
      {#each badNumbers as { i, cell, name } (`${i}:${cell}`)}
        <p class="m-0">{$t(cell === "value" ? "gradebook.scheme.problems.symbolValue" : "gradebook.scheme.problems.symbolPoints", { name: name || $t("gradebook.scheme.row", { n: i + 1 }) })}</p>
      {/each}
    </div>
    <Button variant="outlined" severity="secondary" disabled={busy} onClick={requestClose}>{$t("common.cancel")}</Button>
    <Button loading={busy} disabled={invalid || busy} aria-describedby={invalid ? reasonsId : undefined} onClick={requestSave}>{$t("common.save")}</Button>
  {/snippet}
</Modal>

<ConfirmDialog
  open={confirmConvert > 0}
  title={$t("gradebook.scheme.convertTitle")}
  message={$t("gradebook.scheme.convertBody", { count: confirmConvert })}
  confirmText={$t("gradebook.scheme.convertConfirm")}
  cancelText={$t("common.cancel")}
  onConfirm={save}
  onCancel={() => (confirmConvert = 0)}
/>

<ConfirmDialog
  open={!!pendingRemoval}
  title={$t(pendingRemoval?.kind === "term" ? "gradebook.scheme.removeTermTitle" : "gradebook.scheme.removeCategoryTitle")}
  message={removalMessage}
  confirmText={$t("gradebook.scheme.removeConfirm")}
  cancelText={$t("common.cancel")}
  onConfirm={() => pendingRemoval && dropEntry(pendingRemoval.kind, pendingRemoval.id)}
  onCancel={() => (pendingRemoval = null)}
/>

<ConfirmDialog
  open={!!pendingTemplate}
  title={$t(`gradebook.scheme.replaceTitle.${pendingTemplate?.part ?? "categories"}`)}
  message={pendingTemplate ? $t(`gradebook.scheme.replaceBody.${pendingTemplate.part}`, { name: $t(`gradebook.scheme.templates.${pendingTemplate.id}.title`), years: pendingTemplate.years }) : ""}
  confirmText={$t("gradebook.scheme.replaceConfirm")}
  cancelText={$t("common.cancel")}
  onConfirm={() => pendingTemplate && useTemplate(pendingTemplate.id)}
  onCancel={() => (pendingTemplate = null)}
/>

<ConfirmDialog
  open={dirty.confirming}
  title={$t("gradebook.scheme.discardTitle")}
  message={$t("gradebook.scheme.discardBody")}
  confirmText={$t("gradebook.scheme.discard")}
  cancelText={$t("common.cancel")}
  severity="danger"
  onConfirm={dirty.force}
  onCancel={dirty.cancel}
/>
