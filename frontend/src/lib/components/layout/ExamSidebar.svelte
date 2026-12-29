<script lang="ts">
  import { moduleOn } from "#lib/modules/modules";
  import { faAnglesLeft, faAnglesRight, faArrowLeft } from "@fortawesome/free-solid-svg-icons";
  import { t } from "#lib/i18n";
  import { examCourse, titleStates } from "#lib/utils/examLabel";
  import { minWidth } from "#lib/stores/viewport";
  import { sidebarPreference, setSidebarCollapsed, type ExamNavContext } from "#lib/stores/shell";
  import { Icon, Tooltip } from "#lib/components/ui";
  import InfoTip from "#lib/components/help/InfoTip.svelte";
  import { examNavItems } from "#lib/exam/steps";
  import ExamStepBadge from "./ExamStepBadge.svelte";

  /** Exam navigation (Artemis course sidebar): exam context, the exam's steps, a collapse toggle (64px rail). Shown from `lg`; below that the items live in the nav drawer. Without a saved preference: rail at `lg` and on the grade page, open from `xl`. */
  interface Props {
    context: ExamNavContext;
    pathname: string;
    isGradeActive?: boolean;
  }

  let { context, pathname, isGradeActive = false }: Props = $props();

  const isXl = minWidth("xl", true);

  let collapsed =
    $derived($sidebarPreference === "collapsed" ||
    ($sidebarPreference === null && (!$isXl || isGradeActive)));

  let items = $derived(examNavItems(context.examId, pathname, context.exam?.digitalGrading, $moduleOn));
  let exam = $derived(context.exam);
  let course = $derived(exam ? examCourse(exam) : "");
  // The page's heading names the exam: only facts its title leaves out are listed here.
  let metaLines = $derived(exam ? [exam.testart, course, exam.fach, exam.datum].filter((v): v is string => !!v && !titleStates(exam, v)) : []);
</script>

<aside
  class="hidden shrink-0 flex-col border-r border-line bg-surface-nav transition-[width] duration-200 motion-reduce:transition-none lg:flex {collapsed
    ? 'w-16'
    : 'w-56'}"
  aria-label={$t("exam.sidebar.label")}
>
  <div class="border-b border-line px-2 py-2">
    <div class="flex items-center">
    <Tooltip text={$t("exam.sidebar.back")} placement="right" disabled={!collapsed} wrapperClass="flex min-w-0 flex-1">
      <a
        href="/exams"
        class="flex min-h-9 w-full items-center gap-2 rounded-md px-3 text-sm text-muted no-underline hover:bg-surface-inset hover:text-content pointer-coarse:min-h-11"
        aria-label={collapsed ? $t("exam.sidebar.back") : undefined}
      >
        <Icon icon={faArrowLeft} class="w-4" />
        {#if !collapsed}<span class="truncate">{$t("exam.sidebar.back")}</span>{/if}
      </a>
    </Tooltip>
    {#if !collapsed && exam}<InfoTip text={$t("exam.sidebar.legend")} label={$t("exam.sidebar.legendLabel")} />{/if}
    </div>
    {#if !collapsed && metaLines.length}
      <div class="px-3 pb-1">
        {#each metaLines as line}
          <p class="m-0 truncate text-xs text-muted" title={line}>{line}</p>
        {/each}
      </div>
    {/if}
  </div>

  <nav class="scroll-pane min-h-0 flex-1 overflow-y-auto py-2" aria-label={$t("exam.sidebar.label")}>
    <ul class="m-0 flex list-none flex-col gap-0.5 p-0 px-2">
      {#each items as item (item.step)}
        {#if item.branch === "B"}
          <!-- B replaces 5A–7A: a separator says so before it. -->
          <li aria-hidden="true" class="flex items-center gap-2 px-3 py-1.5 text-xs leading-none text-muted" title={$t("exam.sidebar.orHint")}>
            <span class="h-px flex-1 bg-line"></span>{#if !collapsed}<span>{$t("exam.sidebar.or")}</span><span class="h-px flex-1 bg-line"></span>{/if}
          </li>
        {/if}
        <li>
          <Tooltip text={item.disabledReason ? $t(item.disabledReason) : item.hintKey ? $t(item.hintKey) : $t(item.labelKey)} placement="right" disabled={!collapsed && !item.hintKey && !item.disabledReason} wrapperClass="flex w-full">
            <a
              href={item.href}
              aria-current={item.active ? "page" : undefined}
              aria-label={collapsed ? $t(item.labelKey) : undefined}
              title={item.disabledReason ? $t(item.disabledReason) : undefined}
              class="relative flex min-h-10 w-full items-center gap-3 rounded-md px-3 text-sm font-medium no-underline pointer-coarse:min-h-11 {item.active
                ? 'bg-highlight text-on-highlight before:absolute before:inset-y-1.5 before:left-0 before:w-0.75 before:rounded-full before:bg-primary'
                : 'text-muted hover:bg-surface-inset hover:text-content'} {item.disabledReason ? 'opacity-50' : ''}"
            >
              <Icon icon={item.icon} class="w-4 text-base" />
              {#if !collapsed}
                <span class="min-w-0 flex-1 py-1 leading-tight">
                  {#if item.number}<span class="mr-1 tabular-nums {item.active ? '' : 'text-muted'}" title={$t("exam.sidebar.stepNumber", { number: item.number })}>{item.number}</span>{/if}{$t(item.labelKey)}
                </span>
                <ExamStepBadge status={context.progress[item.step]} step={item.step} />
              {/if}
            </a>
          </Tooltip>
        </li>
      {/each}
    </ul>
  </nav>

  <div class="border-t border-line p-2">
    <button
      type="button"
      class="flex min-h-9 w-full cursor-pointer items-center gap-2 rounded-md border-0 bg-transparent px-3 text-sm text-muted hover:bg-surface-inset hover:text-content pointer-coarse:min-h-11 {collapsed
        ? 'justify-center'
        : ''}"
      aria-expanded={!collapsed}
      aria-label={collapsed ? $t("exam.sidebar.expand") : $t("exam.sidebar.collapse")}
      title={collapsed ? $t("exam.sidebar.expand") : $t("exam.sidebar.collapse")}
      onclick={() => setSidebarCollapsed(!collapsed)}
    >
      <Icon icon={collapsed ? faAnglesRight : faAnglesLeft} />
      {#if !collapsed}<span class="truncate">{$t("exam.sidebar.collapse")}</span>{/if}
    </button>
  </div>
</aside>
