import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';
import {
    faBoxArchive,
    faChartColumn,
    faCommentDots,
    faFileLines,
    faHouse,
    faPenToSquare,
    faPrint,
    faRulerCombined,
    faTableCells,
    faUsers,
    faLayerGroup,
} from '@fortawesome/free-solid-svg-icons';
import type { TranslationKey } from '#lib/i18n';
import type { ModuleName } from '#lib/stores/capabilities';
import { EXAM_STEP_MODULES, GRADE_TAB_MODULES } from '#lib/modules/modules';

/** Exam steps in flow order: the one list behind the sidebar, the phone drawer, the "Next" button and the exam-list cards (issue #212). */
export type ExamStep = 'overview' | 'content' | 'layout' | 'students' | 'print' | 'scan' | 'grade' | 'manual' | 'results' | 'review' | 'export';

export interface ExamNavItem {
    step: ExamStep;
    /** Position in the flow ("1", "5A", "B"); null for the overview, which is no step of its own. */
    number: string | null;
    /** A: the scan branch (scans, MC check, digital grading); B: paper grading instead of it. */
    branch?: StepBranch;
    href: string;
    labelKey: TranslationKey;
    /** A longer explanation shown on hover, for a step whose short name needs it. */
    hintKey?: TranslationKey;
    icon: IconDefinition;
    active: boolean;
    /** Set when the step is greyed out (still linked: the page explains itself); the translate key of the reason. */
    disabledReason?: TranslationKey;
}

/** The two alternative ways from Print to Results: A grades scans, B types in points of papers graded on paper. */
export type StepBranch = 'A' | 'B';

export const EXAM_STEPS: { step: ExamStep; suffix: string; labelKey: TranslationKey; hintKey?: TranslationKey; icon: IconDefinition; branch?: StepBranch }[] = [
    { step: 'overview', suffix: '', labelKey: 'exam.sidebar.overview', icon: faHouse },
    { step: 'content', suffix: '/content', labelKey: 'exam.sidebar.content', icon: faLayerGroup },
    { step: 'layout', suffix: '/layout', labelKey: 'exam.sidebar.layout', icon: faRulerCombined },
    { step: 'students', suffix: '/students', labelKey: 'exam.sidebar.students', icon: faUsers },
    { step: 'print', suffix: '/print', labelKey: 'exam.sidebar.print', icon: faPrint },
    { step: 'scan', suffix: '/scan', labelKey: 'exam.sidebar.scan', icon: faFileLines, branch: 'A' },
    { step: 'grade', suffix: '/grade', labelKey: 'exam.sidebar.grade', icon: faPenToSquare, branch: 'A' },
    { step: 'manual', suffix: '/manual', labelKey: 'exam.sidebar.manual', hintKey: 'exam.sidebar.manualHint', icon: faTableCells, branch: 'B' },
    { step: 'results', suffix: '/results', labelKey: 'exam.sidebar.results', icon: faChartColumn },
    { step: 'review', suffix: '/review', labelKey: 'exam.sidebar.review', icon: faCommentDots },
    { step: 'export', suffix: '/export', labelKey: 'exam.sidebar.export', icon: faBoxArchive },
];

/** Looks up whether an app module is on (issue #219); `$moduleOn` from `lib/modules/modules.ts`. */
export type ModuleLookup = (name: ModuleName) => boolean;
const allOn: ModuleLookup = () => true;

/** A step of a switched-off app module is left out entirely (issue #219). */
export function stepHidden(step: ExamStep, moduleOn: ModuleLookup = allOn): boolean {
    if ((EXAM_STEP_MODULES[step] ?? []).some((name) => !moduleOn(name))) return true;
    // The grade step is its tabs: hidden when none of them is on.
    return step === 'grade' && !Object.values(GRADE_TAB_MODULES).some((name) => moduleOn(name));
}

/** The steps this account shows, in flow order. */
export function visibleExamSteps(moduleOn: ModuleLookup = allOn): typeof EXAM_STEPS {
    return EXAM_STEPS.filter((s) => !stepHidden(s.step, moduleOn));
}

/** Whether A and B are shown as alternatives: only with on-screen grading. Without it, scans (pen grading scanned afterwards, MC detection) come before typing the points, all ordinary steps. */
export function stepsBranch(moduleOn: ModuleLookup = allOn): boolean {
    if (!moduleOn('onscreen_grading')) return false;
    const visible = visibleExamSteps(moduleOn);
    return visible.some((s) => s.branch === 'A') && visible.some((s) => s.branch === 'B');
}

/** The step's branch as shown: none when the other branch is hidden. */
export function shownBranch(step: ExamStep, moduleOn: ModuleLookup = allOn): StepBranch | undefined {
    return stepsBranch(moduleOn) ? EXAM_STEPS.find((s) => s.step === step)?.branch : undefined;
}

/** The step's number as shown ("1"…"4", "5A", "6A", "B", "7"…"9"); null for the overview. Branch B replaces the whole of A, so it has a letter only and the steps after it count on from A. Hidden steps are not counted. */
export function stepNumber(step: ExamStep, moduleOn: ModuleLookup = allOn): string | null {
    const visible = visibleExamSteps(moduleOn);
    const branched = stepsBranch(moduleOn);
    const index = visible.findIndex((s) => s.step === step);
    const entry = visible[index];
    if (!entry || step === 'overview') return null;
    if (branched && entry.branch === 'B') return 'B';
    const n = visible.slice(1, index + 1).filter((s) => !(branched && s.branch === 'B')).length;
    return branched && entry.branch ? `${n}${entry.branch}` : String(n);
}

export function examStepHref(examId: string, step: ExamStep): string {
    const entry = EXAM_STEPS.find((s) => s.step === step);
    return `/exam/${encodeURIComponent(examId)}${entry?.suffix ?? ''}`;
}

/** Why a step is greyed out: with paper grading (`digitalGrading === false`) the scan branch A is unavailable; null otherwise. */
export function stepDisabledReason(step: ExamStep, digitalGrading: boolean | undefined): TranslationKey | null {
    if (digitalGrading !== false) return null;
    return EXAM_STEPS.find((s) => s.step === step)?.branch === 'A' ? 'exam.layout.grading.off' : null;
}

export function examNavItems(examId: string, pathname: string, digitalGrading?: boolean, moduleOn: ModuleLookup = allOn): ExamNavItem[] {
    const base = `/exam/${encodeURIComponent(examId)}`;
    return visibleExamSteps(moduleOn).map(({ step, suffix, labelKey, hintKey, icon }) => {
        const branch = shownBranch(step, moduleOn);
        const href = base + suffix;
        const active =
            step === 'overview' ? pathname === base || pathname === `${base}/` : pathname.startsWith(href);
        const disabledReason = stepDisabledReason(step, digitalGrading) ?? undefined;
        return { step, number: stepNumber(step, moduleOn), branch, href, labelKey, hintKey: branch ? hintKey : undefined, icon, active, disabledReason };
    });
}
