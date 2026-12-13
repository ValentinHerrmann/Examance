<script lang="ts">
  /** New grade in one tap (issue #375): pick how you grade (direct input, criterion sheet, participation log, collected grade (issue #443), import); the kinds of work under each are shortcuts that pick both, the method alone asks the kind. Title (the kind), date, term, category, scale and weight take defaults. A criterion sheet goes on to choose the sheet (issue #387) and its page opens on the plan; "More settings" opens the full item dialog instead. */
  import { untrack } from "svelte";
  import { faClipboardList, faComments, faLayerGroup, type IconDefinition } from "@fortawesome/free-solid-svg-icons";
  import { t, translate } from "#lib/i18n";
  import { Button, Icon, Modal, TextInput, actionIcons } from "#lib/components/ui";
  import RubricEditor from "#lib/components/rubrics/RubricEditor.svelte";
  import SheetPicker from "#lib/components/rubrics/SheetPicker.svelte";
  import { today } from "#lib/courses/courseRoster";
  import type { GradeItemRecord, GradeItemType, GradingScheme } from "#lib/db/schema";
  import { newGradeItem, newRubricItems } from "#lib/gradebook/sheetUse";
  import { ITEM_TYPE_ICONS } from "#lib/gradebook/itemTypeIcons";
  import { createCriterionSheet, listCriterionSheets, type CriterionSheet } from "#lib/api/criterionSheets";
  import { emptyRubric } from "#lib/gradebook/rubrics";
  import { termOf, termRange } from "#lib/gradebook/schemes";
  import { newCollectedItem } from "#lib/gradebook/collected";

  interface Props {
    courseId: string;
    scheme: GradingScheme;
    /** The course's first school year (`courseStartYear`), so dates find their term in a course over several years. */
    startYear?: number | null;
    /** The item to grade now (not stored until its first grade). */
    onCreate: (item: GradeItemRecord) => void;
    /** "Oral" collects participation notes: the item (with its range) is stored at once and the participation page opens. */
    onParticipation: (item: GradeItemRecord) => void;
    /** The items of one use of a criterion sheet, one per grade of the sheet; its page opens on the plan. */
    onCreateRubric: (items: GradeItemRecord[]) => void;
    onMore: () => void;
    /** A collected grade (issue #443): stored at once, then its page opens. */
    onCollected?: (item: GradeItemRecord) => void;
    /** "Import from list…": grades from a pasted list or file. */
    onImport: () => void;
    onClose: () => void;
    /** The methods offered (app modules, issue #219); with only "sheet" the dialog starts at the kind of work. */
    methods?: readonly Method[];
    /** A sheet to choose first ("Use in course…" from the library). */
    preselect?: string;
  }

  type Method = "direct" | "sheet" | "participation" | "collected" | "import";
  const ALL_METHODS: readonly Method[] = ["direct", "sheet", "participation", "import"];
  let { courseId, scheme, startYear = null, onCreate, onCreateRubric, onParticipation, onCollected, onMore, onImport, onClose, methods = ALL_METHODS, preselect = "" }: Props = $props();
  // Only criterion sheets: no method to pick, and nothing to go back to.
  let sheetOnly = $derived(methods.length === 1 && methods[0] === "sheet");
  /** Kinds of work per method, in the order shown; participation is always oral. */
  const KINDS: Record<"direct" | "sheet", readonly GradeItemType[]> = {
    direct: ["abfrage", "practical", "presentation", "project", "other"],
    sheet: ["presentation", "project", "abfrage", "practical", "other"],
  };
  const METHOD_ICONS: Record<Method, IconDefinition> = { direct: actionIcons.edit, sheet: faClipboardList, participation: faComments, collected: faLayerGroup, import: actionIcons.import };

  let step = $state<"method" | "kind" | "sheet">(untrack(() => (sheetOnly ? "kind" : "method")));
  let kindFor = $state<"direct" | "sheet">(untrack(() => (sheetOnly ? "sheet" : "direct")));
  let sheetFor = $state<GradeItemType | null>(null);
  let sheets = $state.raw<CriterionSheet[] | null>(null);
  let sheetsError = $state("");
  let chosen = $state("");
  let editing = $state.raw<CriterionSheet | null>(null);
  let creating = $state(false);
  let otherName = $state("");
  /** "Other" with direct input asks its name first; a sheet use is named after its sheet. */
  let askingName = $state(false);

  const tile = "flex min-h-16 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border border-line bg-surface-raised p-2 text-center text-sm font-semibold text-content hover:bg-surface-inset";
  const kindLink = "cursor-pointer rounded px-1 py-0.5 text-sm text-muted hover:text-content hover:underline focus-visible:outline-2 pointer-coarse:min-h-11";
  let chosenSheet = $derived(sheets?.find((s) => s.id === chosen));
  let modalTitle = $derived.by(() => {
    if (step === "kind") return $t("gradebook.newGrade.kindTitle", { method: $t(`gradebook.newGrade.methods.${kindFor}.title`) });
    if (step === "sheet" && sheetFor) return $t("gradebook.newGrade.sheetTitle", { type: $t(`gradebook.types.${sheetFor}`) });
    return $t("gradebook.newGrade.title");
  });

  const errorText = (err: unknown) => (err instanceof Error ? err.message : String(err));
  /** The muted shortcuts of a method; import lists file kinds as text instead. */
  function kindsOf(method: Method): readonly GradeItemType[] {
    if (method === "direct" || method === "sheet") return KINDS[method];
    return method === "participation" ? ["oral"] : [];
  }

  function create(type: GradeItemType, name = translate(`gradebook.types.${type}`)) {
    onCreate(newGradeItem(courseId, type, name, scheme, today(), startYear));
  }

  /** The term of today as the period; the date is its start, so the item sorts and counts in that term. */
  function createParticipation() {
    const range = termRange(today(), scheme.terms, startYear);
    const item = newGradeItem(courseId, "oral", translate("gradebook.types.oral"), scheme, range.from, startYear);
    onParticipation({ ...item, termId: termOf(range.from, scheme.terms, startYear), participation: range });
  }

  /** A method, with or without its kind: participation and import need no kind, the others ask it when missing. */
  function choose(method: Method, kind?: GradeItemType) {
    askingName = false;
    if (method === "participation") {
      createParticipation();
      return;
    }
    if (method === "import") {
      onImport();
      return;
    }
    if (method === "collected") {
      onCollected?.(newCollectedItem(courseId, translate("gradebook.types.collected"), scheme, today(), startYear));
      return;
    }
    kindFor = method;
    if (!kind) {
      step = "kind";
      return;
    }
    if (method === "direct") {
      if (kind === "other") askingName = true;
      else create(kind);
      return;
    }
    sheetFor = kind;
    step = "sheet";
    if (!sheets) void loadSheets(preselect || undefined);
  }

  async function loadSheets(select?: string) {
    sheetsError = "";
    try {
      sheets = await listCriterionSheets();
      const list = sheets;
      // The asked-for sheet, else the one chosen before, else the first.
      chosen = [select, chosen].find((id) => !!id && list.some((s) => s.id === id)) ?? list[0]?.id ?? "";
    } catch (err) {
      sheetsError = errorText(err);
    }
  }

  /** A new, empty sheet opens in the editor; closing it comes back here with the sheet chosen. */
  async function newSheet() {
    creating = true;
    sheetsError = "";
    try {
      const content = emptyRubric("points", { grade: $t("rubrics.defaults.grade"), section: $t("rubrics.defaults.section"), row: $t("rubrics.defaults.row") });
      editing = await createCriterionSheet($t("rubrics.defaults.name"), content);
    } catch (err) {
      sheetsError = errorText(err);
    } finally {
      creating = false;
    }
  }

  function edited(sheet: CriterionSheet) {
    sheets = [...(sheets ?? []).filter((s) => s.id !== sheet.id), sheet];
    chosen = sheet.id;
  }

  /** The editor saved every change through `edited`; a sheet left untouched still joins the list. */
  function closeEditor() {
    const sheet = editing;
    editing = null;
    if (!sheet) return;
    if (sheets?.some((s) => s.id === sheet.id)) chosen = sheet.id;
    else edited(sheet);
  }

  function sheetNext() {
    if (sheetFor && chosenSheet) onCreateRubric(newRubricItems(courseId, sheetFor, chosenSheet, scheme, today(), startYear));
  }
</script>

{#snippet stepFooter()}
  {#if !sheetOnly || step === "sheet"}
    <Button variant="outlined" severity="secondary" class="me-auto" onClick={() => { step = sheetOnly ? "kind" : "method"; askingName = false; }}>{$t("gradebook.newGrade.back")}</Button>
  {/if}
  {#if step === "sheet"}<Button disabled={!chosenSheet} onClick={sheetNext}>{$t("gradebook.newGrade.toPlan")}</Button>{/if}
{/snippet}

{#if editing}
  <RubricEditor sheet={editing} onSaved={edited} onClose={closeEditor} />
{:else}
  <Modal open title={modalTitle} size="medium" {onClose} footer={step === "method" ? undefined : stepFooter}>
    {#if step === "method"}
      <p class="mt-0 mb-3 text-sm text-muted">{$t("gradebook.newGrade.hint")}</p>
      <div class="flex flex-col gap-2">
        {#each methods as method (method)}
          <div class="rounded-md border border-line bg-surface-raised">
            <button type="button" class="flex w-full cursor-pointer items-center gap-3 rounded-md p-3 pb-1 text-start hover:bg-surface-inset focus-visible:outline-2" onclick={() => choose(method)}>
              <Icon icon={METHOD_ICONS[method]} class="shrink-0 text-lg text-accent" />
              <span class="min-w-0 flex-1">
                <span class="block text-sm font-semibold text-content">{$t(`gradebook.newGrade.methods.${method}.title`)}</span>
                <span class="block text-xs text-muted">{$t(`gradebook.newGrade.methods.${method}.hint`)}</span>
              </span>
            </button>
            <div class="flex flex-wrap items-center gap-x-1 px-3 pb-2 ps-11">
              {#if method === "import" || method === "collected"}
                <span class="text-sm text-muted">{$t(`gradebook.newGrade.${method}Kinds`)}</span>
              {:else}
                {#each kindsOf(method) as kind, i (kind)}
                  {#if i}<span class="text-sm text-muted" aria-hidden="true">·</span>{/if}
                  <button type="button" class={kindLink} onclick={() => choose(method, kind)}>{$t(`gradebook.types.${kind}`)}{kind === "other" && method === "direct" ? "…" : ""}</button>
                {/each}
              {/if}
            </div>
          </div>
        {/each}
      </div>
      <p class="mt-3 mb-0 text-sm text-muted">{$t("gradebook.newGrade.examsHint")} <a href="/exams" class="link">{$t("gradebook.newGrade.toExams")}</a></p>
      <div class="mt-4 flex justify-end">
        <Button variant="text" onClick={onMore}>{$t("gradebook.newGrade.more")}</Button>
      </div>
    {:else if step === "kind"}
      <div class="grid grid-cols-2 gap-2 @md:grid-cols-3">
        {#each KINDS[kindFor] as kind (kind)}
          <button type="button" class="{tile} {askingName && kind === 'other' ? 'border-primary' : ''}" onclick={() => choose(kindFor, kind)}>
            <Icon icon={ITEM_TYPE_ICONS[kind]} class="text-lg text-accent" />
            {$t(`gradebook.types.${kind}`)}
          </button>
        {/each}
      </div>
    {:else}
      <p class="mt-0 mb-3 text-sm text-muted">{$t("gradebook.rubric.sheetHint")}</p>
      <SheetPicker {sheets} error={sheetsError} {chosen} {creating} onChoose={(id) => (chosen = id)} onNew={() => void newSheet()} onRetry={() => void loadSheets()} />
    {/if}
    {#if askingName}
      <form class="mt-3 flex items-end gap-2" onsubmit={(e) => { e.preventDefault(); if (otherName.trim()) create("other", otherName.trim()); }}>
        <TextInput bind:value={otherName} class="min-w-0 flex-1" placeholder={$t("gradebook.newGrade.otherName")} aria-label={$t("gradebook.newGrade.otherName")} autofocus />
        <Button type="submit" disabled={!otherName.trim()}>{$t("gradebook.newGrade.start")}</Button>
      </form>
    {/if}
  </Modal>
{/if}
