<script lang="ts">
  import type { Snippet } from "svelte";
  import type { ExamRecord, ExerciseRecord } from "#lib/db/schema";
  import type { LazyEntry } from "#lib/utils/lazyMap";
  import { t } from "#lib/i18n";
  import { fmt } from "#lib/utils/format";
  import { examCourse, titleStates } from "#lib/utils/examLabel";
  import { exercisesOfVersion, hasSeveralVersions, versionsOf } from "#lib/exam/versions";
  import { Badge, LinkButton } from "#lib/components/ui";
  import LogoPreview from "#lib/components/logo/LogoPreview.svelte";
  import type { ExamLogoPreview, LogoSource } from "#lib/latex/logo";
  import type { TranslationKey } from "#lib/i18n";

  export interface ExamBadgeStats {
    avgScore: number | null;
    count: number;
  }

  interface Props {
    exam: ExamRecord;
    /** "badges" renders only the header badges (for ExpandableCard's badges slot), "facts" the same facts as one quiet line of text. */
    part?: "badges" | "facts" | "body";
    stats?: ExamBadgeStats | undefined;
    /** Undefined = not requested yet (shown as loading). */
    exercises?: LazyEntry<ExerciseRecord[]> | undefined;
    logo?: LazyEntry<ExamLogoPreview> | undefined;
    /** Without it exercise names are plain text. */
    onOpenExercise?: (ex: ExerciseRecord) => void;
    /** Step buttons etc.; omitted in the read-only modal. */
    actions?: Snippet;
  }

  let { exam, part = "body", stats = undefined, exercises: used, logo, onOpenExercise, actions }: Props = $props();

  // One list per version: the links hold an exercise once per version that uses it (issues #339, #348).
  let versionLists = $derived(
    used?.status === "ready" ? versionsOf(exam).map((version) => ({ version, exercises: exercisesOfVersion(used.value, exam, version.id) })) : []
  );
  // A fact the title already states is left out, as with the badges.
  let facts = $derived.by(() => {
    const course = examCourse(exam);
    const said = [
      course && !titleStates(exam, course) && $t("dashboard.examList.classLabel", { course }),
      ...[exam.fach, exam.testart, exam.topic].map((v) => (titleStates(exam, v) ? "" : v)),
      stats && stats.avgScore !== null && $t("dashboard.examList.averageScore", { score: $fmt.number(stats.avgScore) }),
      stats && stats.count > 0 && $t("dashboard.examList.gradedCount", { count: stats.count }),
    ];
    return said.filter(Boolean) as string[];
  });
  let severalVersions = $derived(hasSeveralVersions(exam));

  const SOURCE_LABEL = {
    default: "logo.source.default",
    account: "logo.source.account",
    exam: "logo.source.exam",
    none: "logo.source.none",
  } as const satisfies Record<LogoSource, TranslationKey>;
</script>

{#if part === "facts"}
  {#if facts.length}<span class="min-w-0 text-sm text-muted sm:truncate" title={facts.join(" · ")}>{facts.join(" · ")}</span>{/if}
{:else if part === "badges"}
  {@const courseLabel = examCourse(exam)}
  <!-- A tag never repeats what the title already says. -->
  {#if courseLabel && !titleStates(exam, courseLabel)}
    <Badge>{$t("dashboard.examList.classLabel", { course: courseLabel })}</Badge>
  {/if}
  {#if exam.fach && !titleStates(exam, exam.fach)}
    <Badge>{exam.fach}</Badge>
  {/if}
  {#if exam.testart && !titleStates(exam, exam.testart)}
    <Badge>{exam.testart}</Badge>
  {/if}
  {#if exam.topic && !titleStates(exam, exam.topic)}
    <Badge title={exam.topic}>{exam.topic}</Badge>
  {/if}
  {#if stats && stats.avgScore !== null}
    <Badge>{$t("dashboard.examList.averageScore", { score: stats.avgScore })}</Badge>
  {/if}
  {#if stats && stats.count > 0}
    <Badge>{$t("dashboard.examList.gradedCount", { count: stats.count })}</Badge>
  {/if}
{:else}

<div class="flex flex-wrap gap-x-6 gap-y-1 text-sm text-content">
  {#if exam.datum}
    <span>{$t("dashboard.examList.dateLabel", { date: exam.datum })}</span>
  {:else if exam.createdAt}
    <span>{$t("dashboard.examList.dateLabel", { date: $fmt.date(exam.createdAt) })}</span>
  {/if}
  {#if hasSeveralVersions(exam)}
    <span>{$t("dashboard.examList.versionsCount", { count: versionsOf(exam).length })} ({versionsOf(exam).map((v) => (v.datum ? `${v.label} ${v.datum}` : v.label)).join(", ")})</span>
  {/if}
</div>
{#if exam.retentionUntil}
  <p class="m-0 mt-1 text-xs text-muted">{$t("dashboard.examList.retentionUntil", { date: exam.retentionUntil })}</p>
{/if}

<div class="mt-3">
  <h4 class="m-0 mb-2 text-sm font-semibold text-content">{$t("logo.overviewLabel")}</h4>
  {#if logo === undefined || logo.status === "loading"}
    <p class="m-0 text-sm text-muted">{$t("common.loading")}</p>
  {:else if logo.status === "error"}
    <p class="m-0 text-sm text-danger-fg">{$t("common.loadFailedShort")}</p>
  {:else}
    <div class="flex flex-wrap items-center gap-3">
      <LogoPreview size="sm" bytes={logo.value.bytes} mime={logo.value.info.mime_type} />
      <span class="text-sm text-muted">{$t(SOURCE_LABEL[logo.value.info.source])}</span>
    </div>
  {/if}
</div>

<div class="mt-3">
  <h4 class="m-0 mb-2 text-sm font-semibold text-content">{$t("dashboard.examList.exercisesTitle")}</h4>
  {#if used === undefined || used.status === "loading"}
    <p class="m-0 text-sm text-muted">{$t("dashboard.examList.loadingExercises")}</p>
  {:else if used.status === "error"}
    <p class="m-0 text-sm text-danger-fg">{$t("common.loadFailedShort")}</p>
  {:else if used.value.length === 0}
    <p class="m-0 text-sm text-muted">{$t("dashboard.examList.noExercises")}</p>
  {:else}
    <!-- Versions side by side, wrapping when there is no room (issues #339, #348). -->
    <div class="flex flex-wrap gap-x-6 gap-y-3">
      {#each versionLists as list (list.version.id)}
        <section class="min-w-0 flex-1 basis-56">
          {#if severalVersions}
            <h5 class="m-0 mb-1 text-xs font-semibold text-muted">
              {$t(list.version.kind === "retake" ? "versions.retake" : "versions.group", { label: list.version.label })}
            </h5>
          {/if}
          <ol class="m-0 flex list-none flex-col gap-1 p-0">
            {#each list.exercises as ex, i (ex.id)}
              {@const name = ex.title || ex.name || $t("dashboard.examList.untitledExercise")}
              <li class="flex min-w-0 flex-wrap items-center gap-2 text-sm text-content">
                <span class="w-6 shrink-0 text-right text-muted">{i + 1}.</span>
                {#if onOpenExercise}
                  <LinkButton onClick={() => onOpenExercise(ex)}>{name}</LinkButton>
                {:else}
                  <span class="min-w-0 break-words">{name}</span>
                {/if}
                <Badge>v{ex.version ?? 1}</Badge>
                {#if ex.variantKey && ex.variantKey !== "_General"}
                  <Badge>{ex.variantKey}</Badge>
                {/if}
              </li>
            {/each}
          </ol>
        </section>
      {/each}
    </div>
  {/if}
</div>

{#if actions}
  <div class="mt-3 flex flex-wrap gap-2">
    {@render actions()}
  </div>
{/if}
{/if}
