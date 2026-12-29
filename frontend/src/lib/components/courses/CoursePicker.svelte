<script lang="ts">
  /** Links an exam to one of the teacher's courses (issue #374). Choosing one fills the printed class text from the course title (the exam stays printable without the course details) and offers to take its students over. */
  import { onMount } from "svelte";
  import { get } from "svelte/store";
  import { t } from "#lib/i18n";
  import { Field, Select } from "#lib/components/ui";
  import type { CourseRecord } from "#lib/db/schema";
  import { courseYearsText } from "#lib/courses/rollover";
  import { courseRepository } from "#lib/repositories/rosterRepository";
  import { sessionStore } from "#lib/stores/session";
  import { compareText } from "#lib/utils/listSort";
  import { courseHref } from "#lib/utils/links";

  interface Props {
    value: string | null | undefined;
    onChange: (course: CourseRecord | null) => void;
    /** The linked course once the list has loaded and after every pick; null when none or unknown. */
    onResolve?: (course: CourseRecord | null) => void;
    /** Accent border while no course is linked: the place to start (issue #374). */
    emphasize?: boolean;
    disabled?: boolean;
    compact?: boolean;
    class?: string;
  }

  let { value, onChange, onResolve, emphasize = false, disabled = false, compact = false, class: className = "" }: Props = $props();

  let courses = $state.raw<CourseRecord[]>([]);
  let failed = $state(false);

  onMount(async () => {
    try {
      courses = (await courseRepository.getAll(get(sessionStore).sessionKey)).sort((a, b) => compareText(a.title, b.title));
      onResolve?.(courses.find((c) => c.id === value) ?? null);
    } catch {
      failed = true;
    }
  });

  // Archived courses are offered only when already linked.
  let shown = $derived(courses.filter((c) => !c.archivedAt || c.id === value));
  const label = (c: CourseRecord) => [c.title, courseYearsText(c)].filter(Boolean).join(" · ");

  const selectId = $props.id();
  export function focus() {
    document.getElementById(selectId)?.focus();
  }

  function changed(event: Event) {
    const id = (event.currentTarget as HTMLSelectElement).value;
    const course = courses.find((c) => c.id === id) ?? null;
    onChange(course);
    onResolve?.(course);
  }
</script>

<Field label={$t("courses.picker.label")} hint={failed ? $t("courses.picker.failed") : undefined} info={$t("courses.picker.info")} {compact} class={className} forId={selectId}>
  <div class="flex min-w-0 flex-col gap-0.5">
    <Select id={selectId} size={compact ? "sm" : "md"} value={value ?? ""} onchange={changed} disabled={disabled || failed} class={emphasize && !value ? "border-primary! ring-1 ring-primary" : ""}>
      <option value="">{$t("courses.picker.none")}</option>
      {#each shown as c (c.id)}<option value={c.id}>{label(c)}</option>{/each}
    </Select>
    {#if value}<a class="self-start text-xs text-accent pointer-coarse:inline-flex pointer-coarse:min-h-11 pointer-coarse:items-center" href={courseHref(value)} target="_blank" rel="noopener">{$t("courses.picker.open")}</a>{/if}
  </div>
</Field>
