<script lang="ts">
  import { errorText } from "#lib/utils/errorText";
  /** The course's grading structure (issue #375): a template, the scale, categories with weights, terms and symbol values. `focus="participation"` shows only the symbols (sign → grade) and how participation suggests a grade, for the participation tab (issue #389). A multi-row form, so it keeps a Save button. */
  import { onMount } from "svelte";
  import { faPlus, faXmark } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { Button, ConfirmDialog, Field, Modal, OptionTile, Radio, Select, Switch, TextInput } from "#lib/components/ui";
  import type { CourseRecord, CourseScale, GradingScheme, ParticipationThreshold } from "#lib/db/schema";
  import { SCHEME_TEMPLATES, applyTemplate, courseStartYear, courseYears, defaultCategory, itemsCountedIn, newCategoryId, orderedTerms, newTermId, replacesOwnCategories, schemeFromTemplate, schemeProblems, symbolRenames, withScale, type SchemeLabel, type SchemeTemplateId } from "#lib/gradebook/schemes";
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
  let typedStarts = $state<Record<string, { text: string; bad: boolean }>>({});

  const signature = () => JSON.stringify($state.snapshot([draft, typedStarts]));
  const loaded = JSON.stringify([initial(), {}]);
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

  /** The template waiting for the go-ahead to replace own categories. */
  let pendingTemplate = $state<SchemeTemplateId | null>(null);

  function useTemplate(id: SchemeTemplateId) {
    pendingTemplate = null;
    draft = applyTemplate($state.snapshot(draft) as GradingScheme, id, label);
    typedStarts = {};
  }

  function removeSymbol(i: number) {
    draft.symbols = draft.symbols.filter((_, j) => j !== i);
    symbolFrom = symbolFrom.filter((_, j) => j !== i);
  }

  /** Derived from the terms, so it turns off once every term is back in the first year; the switch only turns it on, so no term moves silently. */
  let twoYears = $derived(courseYears(draft) > 1);

  /** The last term moves into the second school year; a lone term gets a copy there instead, so each year keeps a term. */
  function setTwoYears(on: boolean) {
    if (!on || twoYears || !draft.terms.length) return;
    const last = draft.terms[draft.terms.length - 1];
    if (draft.terms.length === 1) draft.terms = [...draft.terms, { id: newTermId(), name: label("term2"), start: last.start, yearOffset: 1 }];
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

  function setScale(scale: CourseScale) {
    draft = { ...withScale($state.snapshot(draft), scale), templateId: "custom" };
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

  let badTerms = $derived(focus ? [] : draft.terms.map((term, i) => ({ term, i })).filter(({ term }) => typedStarts[term.id]?.bad));

  let calc = $derived(draft.participation?.calc ?? "mean");
  let thresholds = $derived(draft.participation?.thresholds ?? []);

  function setCalc(next: "mean" | "points") {
    draft.participation = { ...draft.participation, calc: next };
  }

  /** Steps stay ordered by points (numeric compare), so the list reads like the table it is. */
  function setThresholds(next: ParticipationThreshold[]) {
    draft.participation = { ...draft.participation, calc: "points", thresholds: [...next].sort((a, b) => a.minPoints - b.minPoints) };
  }

  function setDirectGrades(on: boolean) {
    draft.participation = { ...draft.participation, calc, grades: on || undefined };
  }

  /** A typed step cell commits on change; text that is no number goes back to the stored one. */
  function setThreshold(i: number, field: keyof ParticipationThreshold, input: HTMLInputElement) {
    const n = parseDecimal(input.value);
    if (n === null) {
      input.value = String(thresholds[i][field]);
      return;
    }
    setThresholds(thresholds.map((th, j) => (j === i ? { ...th, [field]: n } : th)));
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
  let invalid = $derived(problems.length > 0 || badTerms.length > 0);
  const reasonsId = $props.id();
  /** The allowed range of step grades and the risk threshold, shown when a value leaves it (#467). */
  let rangeText = $derived($t(draft.scale === "points15" ? "gradebook.scheme.rangePoints" : "gradebook.scheme.rangeGrades"));
  let riskOutOfRange = $derived(draft.riskThreshold !== undefined && !inScaleRange(draft.riskThreshold, draft.scale));
  let stepsOutOfRange = $derived(thresholds.some((th) => !inScaleRange(th.value, draft.scale)));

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

  function dropEntry(kind: "category" | "term", id: string) {
    pendingRemoval = null;
    if (kind === "category") draft.categories = draft.categories.filter((c) => c.id !== id);
    else draft.terms = draft.terms.filter((x) => x.id !== id);
    draft.templateId = "custom";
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
              onRequest={replacesOwnCategories(draft, id, label) ? () => (pendingTemplate = id) : undefined}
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

      <section>
        <h3 class="mt-0 mb-1 text-base font-semibold">{$t("gradebook.scheme.categories")}</h3>
        <p class="mt-0 mb-2 text-sm text-muted">{$t("gradebook.scheme.categoriesHint")}</p>
        <ul class="m-0 flex list-none flex-col gap-2 p-0">
          {#each draft.categories as cat, i (cat.id)}
            <li class="flex flex-wrap items-center gap-2">
              <TextInput bind:value={cat.name} size="sm" class="min-w-0 flex-1" aria-label={$t("gradebook.scheme.categoryName")} invalid={!cat.name.trim()} oninput={() => (draft.templateId = "custom")} />
              <TextInput
                value={String(cat.weight)}
                size="sm"
                inputmode="decimal"
                class="w-20"
                aria-label={$t("gradebook.scheme.weight")}
                invalid={cat.weight <= 0}
                oninput={(e: Event) => ((draft.categories[i].weight = parseDecimal((e.currentTarget as HTMLInputElement).value) ?? 0), (draft.templateId = "custom"))}
              />
              <Radio name="exam-category" value={cat.id} group={draft.categories.find((c) => c.examDefault)?.id} label={$t("gradebook.scheme.examDefault")} onchange={() => ((draft.categories = draft.categories.map((c) => ({ ...c, examDefault: c.id === cat.id }))), (draft.templateId = "custom"))} />
              <Button
                iconOnly
                size="sm"
                variant="text"
                severity="secondary"
                icon={faXmark}
                ariaLabel={$t("gradebook.scheme.removeCategory")}
                disabled={draft.categories.length < 2}
                onClick={() => removeEntry("category", cat.id, cat.name)}
              />
            </li>
          {/each}
        </ul>
        <Button size="sm" variant="text" icon={faPlus} class="mt-2" onClick={() => ((draft.categories = [...draft.categories, { id: newCategoryId(), name: "", weight: 1 }]), (draft.templateId = "custom"))}>
          {$t("gradebook.scheme.addCategory")}
        </Button>
      </section>

      <section>
        <h3 class="mt-0 mb-1 text-base font-semibold">{$t("gradebook.scheme.terms")}</h3>
        <p class="mt-0 mb-2 text-sm text-muted">{$t("gradebook.scheme.termsHint")}</p>
        <ul class="m-0 flex list-none flex-col gap-2 p-0">
          {#each draft.terms as term, i (term.id)}
            <li class="flex flex-wrap items-center gap-2">
              <TextInput bind:value={term.name} size="sm" class="min-w-0 flex-1" aria-label={$t("gradebook.scheme.termName")} invalid={!term.name.trim()} oninput={() => (draft.templateId = "custom")} />
              <TextInput
                value={typedStarts[term.id]?.text ?? dayMonth(term.start)}
                size="sm"
                class="w-24"
                placeholder="15.02."
                aria-label={$t("gradebook.scheme.termStart")}
                invalid={typedStarts[term.id]?.bad}
                aria-describedby={typedStarts[term.id]?.bad ? reasonsId : undefined}
                oninput={(e: Event) => typeStart(i, (e.currentTarget as HTMLInputElement).value)}
                onchange={(e: Event) => commitStart(i, (e.currentTarget as HTMLInputElement).value)}
              />
              {#if twoYears}
                <Select size="sm" class="w-40" value={String(term.yearOffset ?? 0)} aria-label={$t("gradebook.scheme.termYear")} onchange={(e: Event) => setTermYear(i, Number((e.currentTarget as HTMLSelectElement).value))}>
                  <option value="0">{$t("gradebook.scheme.firstYear")}</option>
                  <option value="1">{$t("gradebook.scheme.secondYear")}</option>
                </Select>
              {/if}
              <Button
                iconOnly
                size="sm"
                variant="text"
                severity="secondary"
                icon={faXmark}
                ariaLabel={$t("gradebook.scheme.removeTerm")}
                disabled={draft.terms.length < 2}
                onClick={() => removeEntry("term", term.id, term.name)}
              />
            </li>
          {/each}
        </ul>
        <Button size="sm" variant="text" icon={faPlus} class="mt-2" onClick={() => ((draft.terms = [...draft.terms, { id: newTermId(), name: "", start: "08-01" }]), (draft.templateId = "custom"))}>
          {$t("gradebook.scheme.addTerm")}
        </Button>
        <div class="mt-3">
          <Switch checked={twoYears} disabled={twoYears} label={$t("gradebook.scheme.twoYears")} onChange={setTwoYears} />
          <p class="mt-1 mb-0 text-sm text-muted">{$t(twoYears ? "gradebook.scheme.twoYearsLocked" : "gradebook.scheme.twoYearsHint")}</p>
        </div>
      </section>
    {/if}

    <section>
      <h3 class="mt-0 mb-1 text-base font-semibold">{$t("gradebook.scheme.symbols")}</h3>
      <p class="mt-0 mb-2 text-sm text-muted">{focus ? $t("participation.symbols.hint") : $t("gradebook.scheme.symbolsHint")}</p>
      <ul class="m-0 grid list-none grid-cols-1 gap-2 p-0 @md:grid-cols-2">
        {#each draft.symbols as sym, i (i)}
          <li class="flex items-center gap-2">
            <TextInput bind:value={sym.symbol} size="sm" class="w-20" aria-label={$t("gradebook.scheme.symbol")} invalid={!sym.symbol.trim() || draft.symbols.some((o, j) => j !== i && o.symbol.trim() === sym.symbol.trim())} />
            <TextInput
              value={sym.value === null ? "" : String(sym.value)}
              size="sm"
              inputmode="decimal"
              class="w-32"
              placeholder={$t("gradebook.scheme.noteOnly")}
              aria-label={$t("gradebook.scheme.symbolValue")}
              oninput={(e: Event) => (draft.symbols[i].value = parseDecimal((e.currentTarget as HTMLInputElement).value))}
            />
            {#if calc === "points"}
              <TextInput
                value={sym.points === undefined ? "" : String(sym.points)}
                size="sm"
                inputmode="decimal"
                class="w-20"
                placeholder={$t("gradebook.scheme.symbolPoints")}
                aria-label={$t("gradebook.scheme.symbolPoints")}
                oninput={(e: Event) => (draft.symbols[i].points = parseDecimal((e.currentTarget as HTMLInputElement).value) ?? undefined)}
              />
            {/if}
            <Button
              iconOnly
              size="sm"
              variant="text"
              severity="secondary"
              icon={faXmark}
              ariaLabel={$t("gradebook.scheme.removeSymbol")}
              title={symbolLocked(i) && inUse ? $t("gradebook.scheme.symbolInUse") : $t("gradebook.scheme.removeSymbol")}
              disabled={symbolLocked(i)}
              onClick={() => removeSymbol(i)}
            />
          </li>
        {/each}
      </ul>
      <Button size="sm" variant="text" icon={faPlus} class="mt-2" onClick={() => ((draft.symbols = [...draft.symbols, { symbol: "", value: null }]), (symbolFrom = [...symbolFrom, null]))}>{$t("gradebook.scheme.addSymbol")}</Button>
    </section>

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
        <h4 class="mt-4 mb-1 text-sm font-semibold">{$t("gradebook.scheme.thresholdsTitle")}</h4>
        <p class="mt-0 mb-2 text-sm text-muted">{$t("gradebook.scheme.thresholdsHint")}</p>
        <ul class="m-0 flex list-none flex-col gap-2 p-0">
          {#each thresholds as th, i (i)}
            <li class="flex items-center gap-2">
              <TextInput value={String(th.minPoints)} size="sm" inputmode="decimal" class="w-24" aria-label={$t("gradebook.scheme.thresholdMin")} onchange={(e: Event) => setThreshold(i, "minPoints", e.currentTarget as HTMLInputElement)} />
              <TextInput value={String(th.value)} size="sm" inputmode="decimal" class="w-24" invalid={!inScaleRange(th.value, draft.scale)} aria-label={$t("gradebook.scheme.thresholdValue")} onchange={(e: Event) => setThreshold(i, "value", e.currentTarget as HTMLInputElement)} />
              <Button iconOnly size="sm" variant="text" severity="secondary" icon={faXmark} ariaLabel={$t("gradebook.scheme.removeThreshold")} onClick={() => setThresholds(thresholds.filter((_, j) => j !== i))} />
            </li>
          {/each}
        </ul>
        {#if stepsOutOfRange}<p class="mt-2 mb-0 text-sm text-danger-fg" role="alert">{rangeText}</p>{/if}
        <Button size="sm" variant="text" icon={faPlus} class="mt-2" onClick={() => setThresholds([...thresholds, { minPoints: 0, value: draft.scale === "grades" ? 3 : 8 }])}>{$t("gradebook.scheme.addThreshold")}</Button>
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
  title={$t("gradebook.scheme.replaceTitle")}
  message={pendingTemplate ? $t("gradebook.scheme.replaceBody", { name: $t(`gradebook.scheme.templates.${pendingTemplate}.title`) }) : ""}
  confirmText={$t("gradebook.scheme.replaceConfirm")}
  cancelText={$t("common.cancel")}
  onConfirm={() => pendingTemplate && useTemplate(pendingTemplate)}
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
