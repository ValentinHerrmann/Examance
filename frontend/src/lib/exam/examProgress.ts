import { stepDisabledReason, stepHidden, stepsBranch, visibleExamSteps, type ExamStep, type ModuleLookup } from '#lib/exam/steps';

/** One step's badge; an absent field is unknown (a failed or skipped read) and shows nothing, never a 0. */
export interface StepStatus {
    count?: number;
    total?: number;
    done?: boolean;
    /** Something needs attention, e.g. result mails that did not arrive. */
    alert?: number;
    /** Open objections of students (issue #226): submitted, not yet answered. */
    objections?: number;
}

export type ExamProgress = Partial<Record<ExamStep, StepStatus>>;

export interface ExamProgressInput {
    exerciseCount?: number;
    studentCount?: number;
    submissionCount?: number;
    gradedCount?: number;
    /** The hand-set print checklist (`printStatus`); compiling never sets it. */
    print?: StepStatus;
    /** Open MC items and AI suggestions and the sure MC ones looked at (`mcStatus`); a page visit alone changes nothing. */
    mc?: StepStatus;
    sharedCount?: number;
    notReached?: number;
    objections?: number;
}

/** The grade step (issue #236): open MC items and AI suggestions plus ungraded submissions; a running sample check counts its remaining items, and a student with an open AI item and no total yet counts in both terms (no per-student data here). */
function gradeStatus(input: ExamProgressInput): StepStatus | undefined {
    if (input.gradedCount === undefined || input.submissionCount === undefined) return undefined;
    const ungraded = Math.max(0, input.submissionCount - input.gradedCount);
    const mc = input.mc;
    let mcOpen = 0;
    if (mc && !mc.done) mcOpen = mc.total === undefined ? (mc.count ?? 0) : Math.max(0, mc.total - (mc.count ?? 0));
    return { count: ungraded + mcOpen, done: input.submissionCount > 0 && ungraded === 0 && (mc?.done ?? true) };
}

/** Cheap per-step statuses from counts the caller already has (issue #212). */
export function examProgress(input: ExamProgressInput): ExamProgress {
    const p: ExamProgress = {};
    if (input.exerciseCount !== undefined) p.content = { count: input.exerciseCount, done: input.exerciseCount > 0 };
    if (input.studentCount !== undefined) p.students = { count: input.studentCount, done: input.studentCount > 0 };
    if (input.print !== undefined) p.print = input.print;
    if (input.submissionCount !== undefined) p.scan = { count: input.submissionCount, done: input.submissionCount > 0 };
    const grade = gradeStatus(input);
    if (grade) p.grade = grade;
    if (input.sharedCount !== undefined || input.notReached !== undefined || input.objections !== undefined) {
        p.review = {
            ...(input.sharedCount !== undefined ? { count: input.sharedCount, done: input.sharedCount > 0 } : {}),
            ...(input.notReached ? { alert: input.notReached } : {}),
            ...(input.objections ? { objections: input.objections } : {}),
        };
    }
    return p;
}

/** The step after this one in the flow, or null after the last; steps of switched-off modules are skipped (issue #219). */
export function nextStep(step: ExamStep, digitalGrading?: boolean, moduleOn?: ModuleLookup): ExamStep | null {
    const steps = visibleExamSteps(moduleOn);
    const i = steps.findIndex((s) => s.step === step);
    if (i < 0) return null;
    // The end of branch A (digital grading) skips branch B (paper grading) when they are alternatives, except for an exam graded on paper, whose way is B.
    const branched = stepsBranch(moduleOn);
    let j = i + 1;
    while (branched && digitalGrading !== false && j < steps.length && steps[i].branch === 'A' && steps[j].branch === 'B') j++;
    // With paper grading (no scans) branch A is off: Print goes straight on to B.
    if (digitalGrading === false && steps[j]?.branch === 'A') {
        while (j < steps.length && steps[j].branch === 'A') j++;
    }
    return j < steps.length ? steps[j].step : null;
}

const CONTINUE_ORDER: ExamStep[] = ['content', 'students', 'print', 'scan', 'grade', 'results'];

/** The first step of the main path that is known and not done; unknown steps (a failed or skipped read) are skipped. Its last shown step (Results, or Print without grading) when everything is done. */
export function continueStep(progress: ExamProgress, digitalGrading?: boolean, moduleOn?: ModuleLookup): ExamStep {
    const order = CONTINUE_ORDER.filter((step) => !stepHidden(step, moduleOn));
    const last = order.at(-1);
    for (const step of order) {
        if (step === last) return step;
        if (stepDisabledReason(step, digitalGrading)) continue;
        const status = progress[step];
        if (status && !status.done) return step;
    }
    return last ?? 'content';
}
