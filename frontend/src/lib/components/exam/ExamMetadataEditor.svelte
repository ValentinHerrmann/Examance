<script lang="ts">
  import { untrack } from "svelte";
  import SuggestField from '#lib/components/common/SuggestField.svelte';
  import OverridableText from '#lib/components/exam/OverridableText.svelte';
  import { recordValue } from '#lib/utils/recentValues';
  import { parseExamDatum } from "#lib/utils/listSections";
  import { formatExamCourse, generatedExamTitle, legacyDuration } from '#lib/utils/examLabel';
  import { t, translate } from '#lib/i18n';
  import { Modal, Button, Field, actionIcons, controlClass, controlCompactClass } from '#lib/components/ui';
  import CoursePicker from '#lib/components/courses/CoursePicker.svelte';
  import { moduleOn } from '#lib/modules/modules';
  import { courseExamFields, courseKlasse } from '#lib/courses/courseExamFields';
  import type { CourseRecord } from '#lib/db/schema';
  import { retentionBounds, retentionError } from '#lib/exam/retention';
  import { retentionWindowStore } from '#lib/stores/capabilities';
  import { formatDate } from '#lib/utils/format';

  interface Props {
    isOpen?: boolean;
    /** Generated from the other fields until the teacher overrides it (`generatedExamTitle`, issue #212). */
    editTitle: string;
    editTestart: string;
    editGrade?: string;
    editKlasse?: string;
    /** Printed course override; empty means grade + klasse. */
    editCourse?: string;
    /** The linked course (issue #374), "" for none; picking one prefills the printed course, subject and grade. */
    editCourseId?: string;
    /** The date only; an old unreadable duration text stays in its bracket until minutes are entered (issue #265). */
    editDatum: string;
    /** Working time in whole minutes, null when unset. */
    editDurationMinutes: number | null;
    /** Reading time in whole minutes, null when none (issue #265). */
    editReadingMinutes?: number | null;
    editNr: string;
    editFach: string;
    editTopic?: string;
    /** Topics of the exam's exercises, offered next to the previously used exam topics. */
    topicSuggestions?: string[];
    editLehrernachname: string;
    editRetentionUntil: string;
    /** Create mode ("New exam", M1): own heading and save label; layout and grading key are set later on the Exam and Results pages (issue #212). */
    create?: boolean;
    /** The dialog's error (e.g. a refused create). */
    error?: string;
    busy?: boolean;
    /** Renders the fields in place (the Overview page, issue #212) instead of a dialog; the owner saves every change itself (`utils/autosave.ts`) and calls `remember()` after a save. */
    inline?: boolean;
    onSave?: () => void;
    onCancel?: () => void;
  }

  let {
    isOpen = false,
    editTitle = $bindable(),
    editTestart = $bindable(),
    editGrade = $bindable(""),
    editKlasse = $bindable(""),
    editCourse = $bindable(""),
    editCourseId = $bindable(""),
    editDatum = $bindable(),
    editDurationMinutes = $bindable(),
    editReadingMinutes = $bindable(null),
    editNr = $bindable(),
    editFach = $bindable(),
    editTopic = $bindable(""),
    topicSuggestions = [],
    editLehrernachname = $bindable(),
    editRetentionUntil = $bindable(),
    create = false,
    error = "",
    busy = false,
    inline = false,
    onSave = () => {},
    onCancel = () => {}
  }: Props = $props();

  let editDatumDate = $state("");
  // Without a full date the exam list cannot file the exam in a school year (issue #252).
  let datumUnclear = $derived(parseExamDatum(editDatumDate) === null);
  // An old duration text that is no whole number of minutes: printed as before until minutes replace it.
  let legacyDauer = $state("");
  // The minutes as typed: an unusable number stays visible with a hint and leaves the stored value alone.
  let durationText = $state(untrack(() => (editDurationMinutes ? String(editDurationMinutes) : "")));
  let lastSyncedDuration = untrack(() => editDurationMinutes);
  let durationInvalid = $derived(durationText.trim() !== "" && parseMinutes(durationText) === null);
  // The reading time the same way; 0 is allowed and means none.
  let readingText = $state(untrack(() => (editReadingMinutes ? String(editReadingMinutes) : "")));
  let lastSyncedReading = untrack(() => editReadingMinutes ?? null);
  let readingInvalid = $derived(readingText.trim() !== "" && parseMinutes(readingText, 0) === null);
  let lastSyncedEditDatum = "";
  // An empty or out-of-window date is never saved; the stored one stays until a valid date replaces it.
  let retentionInvalid = $derived(retentionError(editRetentionUntil, $retentionWindowStore));
  const retentionMessage = { required: "exam.metadataEditor.retentionRequired", past: "exam.metadataEditor.retentionPast", tooSoon: "exam.metadataEditor.retentionTooSoon", tooFar: "exam.metadataEditor.retentionTooFar" } as const;
  // The server's window, named in the hint of an out-of-window date.
  let retentionLimits = $derived.by(() => {
    const { earliest, latest } = retentionBounds($retentionWindowStore);
    return { earliest: formatDate(earliest), latest: formatDate(latest) };
  });

  const generateTitle = () =>
    generatedExamTitle(
      { testart: editTestart, nr: editNr, fach: editFach, grade: editGrade, klasse: editKlasse, course: editCourse, datum: editDatum },
      translate("exam.nav.examFallback"),
    );
  let generatedTitle = $derived(generateTitle());
  // Generated or custom is decided by comparison, so no flag is stored; an empty title counts as generated.
  let titleCustom = $derived(!!editTitle.trim() && editTitle !== generatedTitle);
  // The linked course once the picker has loaded it; until then nothing counts as differing from it.
  let linkedCourse = $state.raw<CourseRecord | null>(null);
  let courseUnknown = $derived(!!editCourseId && linkedCourse?.id !== editCourseId);
  let linked = $derived(editCourseId && linkedCourse?.id === editCourseId ? linkedCourse : null);
  let derivedCourse = $derived(formatExamCourse(editGrade, editKlasse));
  let printedCourse = $derived(editCourse?.trim() || derivedCourse);
  let courseCustom = $derived(linked ? printedCourse !== linked.title.slice(0, 50) : !courseUnknown && !!editCourse?.trim());
  // A value differs from the course only when the course has one.
  const differs = (value: string, from: string | undefined) => !!linked && !!from && value.trim() !== from.trim();
  // The title the fields generated last time: a title still equal to it follows the next change.
  let lastGenerated = untrack(() => generateTitle());

  function handleDatumChange() {
    if (editDurationMinutes) legacyDauer = "";
    const date = editDatumDate.trim();
    const formatted = legacyDauer ? `${date} (${legacyDauer})`.trim() : date;
    editDatum = formatted;
    lastSyncedEditDatum = formatted;
  }

  function parseMinutes(text: string, min = 1): number | null {
    const minutes = Number(text.trim());
    return Number.isInteger(minutes) && minutes >= min && minutes <= 1440 ? minutes : null;
  }

  function handleReadingInput() {
    if (readingInvalid) return;
    editReadingMinutes = parseMinutes(readingText, 0) || null;
    lastSyncedReading = editReadingMinutes;
  }

  function handleDurationInput() {
    if (durationInvalid) return;
    editDurationMinutes = parseMinutes(durationText);
    lastSyncedDuration = editDurationMinutes;
    handleDatumChange();
  }

  /** A picked course fills what it knows; every field stays editable. */
  function pickCourse(course: CourseRecord | null) {
    editCourseId = course?.id ?? "";
    linkedCourse = course;
    if (!course) return;
    const filled = courseExamFields(course);
    editCourse = filled.course;
    editKlasse = filled.klasse;
    if (filled.fach) editFach = filled.fach;
    if (filled.grade) editGrade = filled.grade;
  }

  /** Offers the saved values as suggestions next time; after a save, not on every keystroke. */
  export function remember() {
    if (editTestart) recordValue("exam.testart", editTestart);
    if (editGrade) recordValue("exam.grade", editGrade);
    if (editKlasse) recordValue("exam.klasse", editKlasse);
    if (editFach) recordValue("exam.fach", editFach);
    if (editTopic) recordValue("exam.topic", editTopic);
    if (editLehrernachname) recordValue("exam.lehrernachname", editLehrernachname);
  }

  function handleSave() {
    handleDatumChange();
    if (!editTitle.trim()) editTitle = generatedTitle;
    remember();
    onSave();
  }

  $effect.pre(() => {
    const d = editDatum;
    untrack(() => {
      if (d !== lastSyncedEditDatum) {
        lastSyncedEditDatum = d;
        const parsed = legacyDuration(d);
        editDatumDate = parsed.date;
        legacyDauer = parsed.text;
      }
    });
  });

  $effect.pre(() => {
    const minutes = editReadingMinutes ?? null;
    untrack(() => {
      if (minutes !== lastSyncedReading) {
        lastSyncedReading = minutes;
        readingText = minutes ? String(minutes) : "";
      }
    });
  });

  // A value set from outside (another exam, a reset) replaces what was typed.
  $effect.pre(() => {
    const minutes = editDurationMinutes;
    untrack(() => {
      if (minutes !== lastSyncedDuration) {
        lastSyncedDuration = minutes;
        durationText = minutes ? String(minutes) : "";
      }
    });
  });

  $effect.pre(() => {
    const g = generatedTitle;
    untrack(() => {
      if (!editTitle.trim() || editTitle === lastGenerated) editTitle = g;
      lastGenerated = g;
    });
  });

  const field = "min-w-0";
  const input = `${controlClass} ${controlCompactClass}`;
</script>

{#snippet fields()}
  <OverridableText
    class="mb-3"
    text={editTitle || generatedTitle}
    custom={titleCustom}
    label={$t("exam.metadataEditor.examTitle")}
    editLabel={$t("exam.metadataEditor.titleEdit")}
    resetLabel={$t("exam.metadataEditor.titleReset")}
    customLabel={$t("exam.metadataEditor.titleCustom")}
    hint={$t("exam.metadataEditor.titleHint")}
    onChange={(v) => (editTitle = v)}
    onReset={() => (editTitle = generatedTitle)}
  />
  <!-- The course row first (issue #374): the course and the values it fills, shown as text with a pen so they read as filled in, not typed. -->
  <div class="mb-3 grid xl:mb-4 grid-cols-2 items-start gap-x-3 gap-y-3 border-y border-line py-3 xl:py-4 @lg:grid-cols-6 @2xl:grid-cols-12">
    {#if $moduleOn("courses")}<CoursePicker compact emphasize class="{field} col-span-2 @2xl:col-span-3" value={editCourseId} onChange={pickCourse} onResolve={(c) => (linkedCourse = c)} />{/if}
    <OverridableText
      variant="field"
      class="{field} @lg:col-span-2 @2xl:col-span-3"
      text={editFach}
      custom={differs(editFach, linked?.subject)}
      maxlength={100}
      label={$t("exam.metadataEditor.fach")}
      editLabel={$t("exam.metadataEditor.fieldEdit", { field: $t("exam.metadataEditor.fach") })}
      resetLabel={$t("exam.metadataEditor.fieldReset")}
      customLabel={$t("exam.metadataEditor.fieldCustom")}
      hint={$t("exam.metadataEditor.fieldHint")}
      onChange={(v) => (editFach = v)}
      onReset={() => (editFach = linked?.subject?.slice(0, 100) ?? editFach)}
    />
    <OverridableText
      variant="field"
      class="{field} @2xl:col-span-2"
      text={editGrade}
      custom={differs(editGrade, linked?.grade)}
      maxlength={50}
      label={$t("exam.metadataEditor.grade")}
      editLabel={$t("exam.metadataEditor.fieldEdit", { field: $t("exam.metadataEditor.grade") })}
      resetLabel={$t("exam.metadataEditor.fieldReset")}
      customLabel={$t("exam.metadataEditor.fieldCustom")}
      hint={$t("exam.metadataEditor.fieldHint")}
      onChange={(v) => (editGrade = v)}
      onReset={() => (editGrade = linked?.grade?.slice(0, 50) ?? editGrade)}
    />
    <OverridableText
      variant="field"
      class="{field} @2xl:col-span-2"
      text={editKlasse}
      custom={!!linked && editKlasse.trim() !== courseKlasse(linked.title, linked.grade)}
      maxlength={50}
      label={$t("exam.metadataEditor.klasse")}
      editLabel={$t("exam.metadataEditor.fieldEdit", { field: $t("exam.metadataEditor.klasse") })}
      resetLabel={$t("exam.metadataEditor.fieldReset")}
      customLabel={$t("exam.metadataEditor.fieldCustom")}
      hint={$t("exam.metadataEditor.fieldHint")}
      onChange={(v) => (editKlasse = v)}
      onReset={() => (editKlasse = linked ? courseKlasse(linked.title, linked.grade) : editKlasse)}
    />
    <!-- The printed course (\Klasse): the course name, without a course grade + class; the pen sets an own value. -->
    <OverridableText
      variant="field"
      class="{field} col-span-2 @lg:col-span-2 @2xl:col-span-2"
      text={printedCourse}
      custom={courseCustom}
      maxlength={50}
      label={$t("exam.metadataEditor.course")}
      editLabel={$t("exam.metadataEditor.courseEdit")}
      resetLabel={linked ? $t("exam.metadataEditor.courseResetLinked") : $t("exam.metadataEditor.courseReset")}
      customLabel={$t("exam.metadataEditor.courseCustom")}
      hint={$t("exam.metadataEditor.courseHint")}
      onChange={(v) => (editCourse = v === derivedCourse ? "" : v)}
      onReset={() => (editCourse = linked ? linked.title.slice(0, 50) : "")}
    />
  </div>
  <!-- What the exam is, then its times; 12 columns on wide cards, so each group is one row (issue #212). -->
  <div class="mb-3 grid xl:mb-4 grid-cols-2 items-start gap-x-3 gap-y-3 @lg:grid-cols-6 @2xl:grid-cols-12">
    <SuggestField compact id="editTestart" class="{field} @lg:col-span-4 @2xl:col-span-3" label={$t("exam.metadataEditor.testart")} storageKey="exam.testart" bind:value={editTestart} maxlength={100} />
    <Field compact class="{field} @lg:col-span-2 @2xl:col-span-1" label={$t("exam.metadataEditor.nr")} forId="editNr">
      {#snippet children({ id })}
        <input {id} type="text" bind:value={editNr} maxlength={10} class={input} />
      {/snippet}
    </Field>
    <SuggestField
      compact
      id="editTopic"
      label={$t("exam.metadataEditor.topic")}
      info={$t("exam.metadataEditor.topicHint")}
      storageKey="exam.topic"
      extraSuggestions={topicSuggestions}
      bind:value={editTopic}
      maxlength={200}
      placeholder={$t("exam.metadataEditor.topicPlaceholder")}
      class="{field} col-span-2 @lg:col-span-3 @2xl:col-span-5"
    />
    <SuggestField compact id="editLehrernachname" class="{field} col-span-2 @lg:col-span-3 @2xl:col-span-3" label={$t("exam.metadataEditor.lehrernachname")} storageKey="exam.lehrernachname" bind:value={editLehrernachname} maxlength={100} />
  </div>
  <div class="border-t border-line pt-3 xl:pt-4 grid grid-cols-2 items-start gap-x-3 gap-y-3 @lg:grid-cols-6 @2xl:grid-cols-12">
    <Field compact class="{field} @lg:col-span-3 @2xl:col-span-3" label={$t("exam.metadataEditor.datum")} forId="editDatumDate" hint={datumUnclear ? $t("exam.metadataEditor.datumUnclear") : undefined}>
      {#snippet children({ id })}
        <input {id} type="text" bind:value={editDatumDate} oninput={handleDatumChange} placeholder="14.08.2026" class={input} />
      {/snippet}
    </Field>
    <Field compact class="{field} @lg:col-span-3 @2xl:col-span-3" label={$t("exam.metadataEditor.dauer")} forId="editDauer" hint={legacyDauer && !durationInvalid ? $t("exam.metadataEditor.dauerLegacy", { text: legacyDauer }) : undefined} error={durationInvalid ? $t("exam.metadataEditor.dauerInvalid") : undefined}>
      {#snippet children({ id })}
        <input {id} type="text" inputmode="numeric" bind:value={durationText} oninput={handleDurationInput} aria-invalid={durationInvalid ? "true" : undefined} placeholder="30" class={input} />
      {/snippet}
    </Field>
    <Field compact class="{field} @lg:col-span-3 @2xl:col-span-3" label={$t("exam.metadataEditor.reading")} info={$t("exam.metadataEditor.readingHint")} forId="editReading" error={readingInvalid ? $t("exam.metadataEditor.readingInvalid") : undefined}>
      {#snippet children({ id })}
        <input {id} type="text" inputmode="numeric" bind:value={readingText} oninput={handleReadingInput} aria-invalid={readingInvalid ? "true" : undefined} placeholder="0" class={input} />
      {/snippet}
    </Field>
    <Field compact class="{field} @lg:col-span-3 @2xl:col-span-3" label={$t("exam.metadataEditor.retentionUntil")} info={$t("exam.metadataEditor.retentionHint")} forId="editRetention" error={retentionInvalid ? $t(retentionMessage[retentionInvalid], retentionLimits) : undefined}>
      {#snippet children({ id })}
        <input {id} type="date" bind:value={editRetentionUntil} aria-invalid={retentionInvalid ? "true" : undefined} class={input} />
      {/snippet}
    </Field>
  </div>
{/snippet}

{#if inline}
  <div class="@container">
    {@render fields()}
  </div>
{:else}
<Modal
  open={isOpen}
  size="large"
  title={create ? $t("exam.metadataEditor.createHeading") : $t("exam.metadataEditor.heading")}
  {error}
  onClose={onCancel}
>
  <div class="@container">{@render fields()}</div>
{#snippet footer()}
    <Button variant="outlined" severity="secondary" icon={actionIcons.remove} onClick={onCancel}>{$t("common.cancel")}</Button>
    <Button onClick={handleSave} loading={busy} disabled={busy}>
      {create ? $t("exam.metadataEditor.createButton") : $t("common.save")}
    </Button>
  {/snippet}
</Modal>
{/if}
