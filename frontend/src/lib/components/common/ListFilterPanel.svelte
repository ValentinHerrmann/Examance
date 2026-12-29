<script lang="ts">
  import { t } from "#lib/i18n";
  import { FilterPills, Select, TextInput } from "#lib/components/ui";

  /** Filter panel shared by the exam and exercise overviews (search, grade/subject selects, category pills). The topic select shows only with `topicOptions` (the exercise overview filters topics by pills instead). Mounted in both the desktop sidebar and the phone drawer, so select ids are unique per instance. */
  interface Props {
    searchQuery?: string;
    searchPlaceholder: string;
    selectedGrade?: string;
    selectedSubject?: string;
    selectedTopic?: string;
    gradeOptions?: string[];
    subjectOptions?: string[];
    topicOptions?: string[];
    pillOptions?: { value: string; label: string; count: number }[];
    pillSelected?: string;
    pillAllLabel: string;
    onPillSelect: (value: string) => void;
    /** With options, a "Sort by" select shows above the filters; `sortKey` is the chosen value. */
    sortOptions?: { value: string; label: string }[];
    sortKey?: string;
  }

  let {
    searchQuery = $bindable(""),
    searchPlaceholder,
    selectedGrade = $bindable("ALL"),
    selectedSubject = $bindable("ALL"),
    selectedTopic = $bindable("ALL"),
    gradeOptions = [],
    subjectOptions = [],
    topicOptions = [],
    pillOptions = [],
    pillSelected = "ALL",
    pillAllLabel,
    onPillSelect,
    sortOptions = [],
    sortKey = $bindable(""),
  }: Props = $props();

  const uid = $props.id();
  const id = `list-filter-${uid}`;

  // A chosen value stays listed after its last item is gone, or the filter would hide everything with no way back.
  const withSelected = (options: string[], selected: string) =>
    selected === "ALL" || options.includes(selected) ? options : [...options, selected];
  let grades = $derived(withSelected(gradeOptions, selectedGrade));
  let subjects = $derived(withSelected(subjectOptions, selectedSubject));
  let topics = $derived(withSelected(topicOptions, selectedTopic));
</script>

<div class="flex min-w-0 flex-col gap-3">
  <div data-filter-section="search">
    <TextInput type="text" placeholder={searchPlaceholder} aria-label={$t("common.filters.search")} bind:value={searchQuery} />
  </div>

  {#if sortOptions.length > 0}
    <div class="flex min-w-0 flex-col gap-1 text-sm text-content" data-filter-section="sort">
      <label class="text-muted" for="{id}-sort">{$t("common.sort.label")}</label>
      <Select size="sm" class="px-2! pointer-coarse:min-h-11 pointer-coarse:text-base" id="{id}-sort" bind:value={sortKey}>
        {#each sortOptions as option (option.value)}
          <option value={option.value}>{option.label}</option>
        {/each}
      </Select>
    </div>
  {/if}

  <div class="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
    {#if grades.length > 0}
      <div class="flex min-w-0 flex-col gap-1 text-sm text-content" data-filter-section="grade">
        <label class="text-muted" for="{id}-grade">{$t("common.filters.grade")}</label>
        <Select size="sm" class="px-2! pointer-coarse:min-h-11 pointer-coarse:text-base" id="{id}-grade" bind:value={selectedGrade}>
          <option value="ALL">{$t("common.filters.allGrades")}</option>
          {#each grades as g}
            <option value={g}>{$t("common.filters.gradeOption", { grade: g })}</option>
          {/each}
        </Select>
      </div>
    {/if}

    {#if subjects.length > 0}
      <div class="flex min-w-0 flex-col gap-1 text-sm text-content" data-filter-section="subject">
        <label class="text-muted" for="{id}-subject">{$t("common.filters.subject")}</label>
        <Select size="sm" class="px-2! pointer-coarse:min-h-11 pointer-coarse:text-base" id="{id}-subject" bind:value={selectedSubject}>
          <option value="ALL">{$t("common.filters.allSubjects")}</option>
          {#each subjects as s}
            <option value={s}>{s}</option>
          {/each}
        </Select>
      </div>
    {/if}

    {#if topics.length > 0}
      <div class="flex min-w-0 flex-col gap-1 text-sm text-content sm:col-span-2 lg:col-span-1 xl:col-span-2" data-filter-section="topic">
        <label class="text-muted" for="{id}-topic">{$t("common.filters.topic")}</label>
        <Select size="sm" class="px-2! pointer-coarse:min-h-11 pointer-coarse:text-base" id="{id}-topic" bind:value={selectedTopic}>
          <option value="ALL">{$t("common.filters.allTopics")}</option>
          {#each topics as topic}
            <option value={topic}>{topic}</option>
          {/each}
        </Select>
      </div>
    {/if}
  </div>

  {#if pillOptions.length > 0}
    <div data-filter-section="pills" data-filter-commit>
      <FilterPills selected={pillSelected} allLabel={pillAllLabel} options={pillOptions} onSelect={onPillSelect} />
    </div>
  {/if}
</div>
