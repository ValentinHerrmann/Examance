import type { ExamProgress } from '#lib/exam/examProgress';
import type { McCheckSummary } from '#lib/grading/mcVerification';
import type { LargePrint, StepChecks } from '#lib/exam/examChecks';
import { writable } from 'svelte/store';
import { safeLocalStorage } from '#lib/utils/storage';
import type { ExamRecord } from '#lib/db/schema';

/** App-shell state shared by navbar, navigation drawer and exam sidebar. Presentational only; nothing here touches the vault. */

/** Phone / iPad-portrait navigation drawer (opened by the navbar burger). */
export const mobileNavOpen = writable(false);

/** Collapse preference of a side column. `null` = automatic (by width); an explicit toggle is remembered across sessions. */
export type SidebarPreference = 'open' | 'collapsed' | null;

function collapsePreference(key: string) {
    const saved = safeLocalStorage.getItem(key);
    const initial = new Map<string | null, SidebarPreference>([['true', 'collapsed'], ['false', 'open']]);
    const store = writable<SidebarPreference>(initial.get(saved) ?? null);
    return {
        store,
        set(collapsed: boolean): void {
            safeLocalStorage.setItem(key, collapsed ? 'true' : 'false');
            store.set(collapsed ? 'collapsed' : 'open');
        },
    };
}

/** Exam sidebar: automatic = 64px rail at `lg` and on the grade page, open from `xl`. */
const sidebar = collapsePreference('bg_sidebar_collapsed');
export const sidebarPreference = sidebar.store;
export const setSidebarCollapsed = sidebar.set;

/** Overview filter column (issue #358): automatic = rail below `xl`, open from `xl`. */
const filterColumn = collapsePreference('bg_filter_collapsed');
export const filterPreference = filterColumn.store;
export const setFilterCollapsed = filterColumn.set;

/** The exam the current route belongs to, published by routes/exam/[id]/+layout so the drawer can list its steps on phones. */
export interface ExamNavContext {
    examId: string;
    exam: ExamRecord | null;
    submissionCount: number;
    /** False until the exam's data was read once; afterwards a step without an entry could not be read. */
    loaded: boolean;
    /** Step badges (issue #212); a step without an entry shows none. */
    progress: ExamProgress;
}

/** The open exam's hand-set ticks and the fingerprints they are checked against (issue #212); the layout loads them, the Print and MC pages change them. */
export interface ExamChecksState {
    examId: string;
    checks: StepChecks;
    /** Fingerprints of the exam content and of its students; null while a read failed. */
    stamps: { content: string; students: string; large?: LargePrint } | null;
}

export const examChecksState = writable<ExamChecksState | null>(null);

export const examNavContext = writable<ExamNavContext | null>(null);

/** The MC step's counts, set by the layout (from the scans) and refreshed by the verify page after each review. */
export const examMcState = writable<({ examId: string } & McCheckSummary) | null>(null);
