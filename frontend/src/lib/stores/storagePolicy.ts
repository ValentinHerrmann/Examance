import { writable, get } from 'svelte/store';
import { safeLocalStorage } from '#lib/utils/storage';
import { translate } from '#lib/i18n';

/** Where an account keeps its grading results (docs/dev/storage_modes.md). Exams and exercises always live on the server; `hybrid` keeps students, submissions and scores in one browser only. Which modes an account may choose comes from the server (`lib/stores/capabilities.ts`), never from a hard-coded list. */
export const STORAGE_MODES = ['all-server', 'hybrid'] as const;
export type StorageMode = (typeof STORAGE_MODES)[number];

export function isStorageMode(value: unknown): value is StorageMode {
    return (STORAGE_MODES as readonly unknown[]).includes(value);
}

export interface StoragePolicy {
    /** The account's mode as the server reported it; null until the account has chosen one. */
    storageMode: StorageMode | null;
    latexCompilation: 'server' | 'local';
}

/** Pre-#47 browsers kept the mode per browser under this key. It is read once, when the workspace manifest is created (`legacyCachedMode`), and then removed; the account's mode lives on the server. */
const LEGACY_MODE_KEY = 'bg_storage_policy';
/** The LaTeX engine is a per-browser preference with its own key. */
const LATEX_KEY = 'bg_latex_compilation';
/** Set once this browser was moved to the browser engine (or had nothing to move); `LocalLatexNotice` moves every browser once. */
const LOCAL_SWITCH_KEY = 'bg_latex_local_switch';
/** Set once a low-memory browser (iPads, devices with 4 GB or less) was moved to the server engine; a later choice in Settings is kept. */
const LOW_MEMORY_SERVER_KEY = 'bg_latex_low_memory_server';

/** The storage mode decides which store every repository uses, so it is only settable via `commitStorageMode` with a token from `armStorageModeSwitch` (only `lib/db/workspace.ts` calls it); `updateSetting` is narrowed to `latexCompilation` so any other caller is a compile error. */
let activeSwitchToken: string | null = null;

/** Called by the workspace layer right before it publishes the account's mode. */
export function armStorageModeSwitch(): string {
  activeSwitchToken = crypto.randomUUID();
  return activeSwitchToken;
}

/** Called once the change is committed or abandoned. */
export function disarmStorageModeSwitch(): void {
  activeSwitchToken = null;
}

/** No storage mode by default: every account chooses one explicitly. The LaTeX default is the browser engine (faster, live preview); only an explicit choice is persisted. */
export const DEFAULT_POLICY: StoragePolicy = {
    storageMode: null,
    latexCompilation: 'local',
};

export function getStoragePolicyBadge(policy: StoragePolicy): { text: string; title: string } {
    if (policy.storageMode === 'all-server') {
        return {
            text: translate('storagePolicy.allServer'),
            title: translate('storagePolicy.allServerTitle'),
        };
    }
    if (policy.storageMode === 'hybrid') {
        return {
            text: translate('storagePolicy.hybridShort'),
            title: translate('storagePolicy.hybridTitle'),
        };
    }
    return {
        text: translate('storagePolicy.notChosen'),
        title: translate('storagePolicy.notChosenTitle'),
    };
}

function parseLatex(value: unknown): 'server' | 'local' | null {
    return value === 'server' || value === 'local' ? value : null;
}

/** The per-browser mode a pre-#47 browser had cached, for legacy detection only: `'all-local'` when the browser used local mode (the old default, also when nothing was cached). Removes the key. */
export function legacyCachedMode(): StorageMode | 'all-local' {
    const saved = safeLocalStorage.getItem(LEGACY_MODE_KEY);
    if (!saved) return 'all-local';
    try {
        const parsed = JSON.parse(saved);
        if (isStorageMode(parsed.storageMode)) return parsed.storageMode;
        if (parsed.examAndExerciseStorage === 'server') {
            return parsed.resultsAndStudentsData === 'server' ? 'all-server' : 'hybrid';
        }
    } catch {
        // Unreadable: treat like the old default.
    }
    return 'all-local';
}

/** Drops the pre-manifest cache; only once the manifest that carries it has been committed (F17). */
export function forgetLegacyCachedMode(): void {
    safeLocalStorage.removeItem(LEGACY_MODE_KEY);
}

function getInitialPolicy(): StoragePolicy {
    let legacyLatex: 'server' | 'local' | null = null;
    try {
        legacyLatex = parseLatex(JSON.parse(safeLocalStorage.getItem(LEGACY_MODE_KEY) ?? '{}').latexCompilation);
    } catch {
        // ignore
    }
    const latexCompilation =
        parseLatex(safeLocalStorage.getItem(LATEX_KEY)) ?? legacyLatex ?? DEFAULT_POLICY.latexCompilation;
    // The mode is unknown until `openWorkspace()` has asked the server.
    return { storageMode: null, latexCompilation };
}

function createStoragePolicyStore() {
    const { subscribe, set, update } = writable<StoragePolicy>(getInitialPolicy());

    // Another tab changed the engine: follow it. Mode changes reload the tab instead (`workspaceSync.ts`).
    if (typeof window !== 'undefined') {
        window.addEventListener('storage', (event) => {
            if (event.key !== LATEX_KEY) return;
            const latexCompilation = parseLatex(event.newValue);
            if (latexCompilation) update((current) => ({ ...current, latexCompilation }));
        });
    }

    return {
        subscribe,
        /** Replaces the whole policy. Tests only. */
        setPolicy(policy: StoragePolicy) {
            safeLocalStorage.setItem(LATEX_KEY, policy.latexCompilation);
            set(policy);
        },

        /** Everything except the storage mode, deliberately not assignable here (see `armStorageModeSwitch`). */
        updateSetting<K extends 'latexCompilation'>(key: K, value: StoragePolicy[K]) {
            safeLocalStorage.setItem(LATEX_KEY, value);
            update((current) => ({ ...current, [key]: value }));
        },

        /** Publishes the account's mode; only reachable from the workspace layer. @throws if `token` isn't the armed one. */
        commitStorageMode(mode: StorageMode | null, token: string) {
            if (!activeSwitchToken || token !== activeSwitchToken) {
                throw new Error(
                    'Refusing to change the storage mode outside the workspace layer. ' +
                        'Use services/resultsMover.ts, which moves the results first.'
                );
            }
            update((current) => ({ ...current, storageMode: mode }));
        }
    };
}

export const storagePolicyStore = createStoragePolicyStore();

/** Whether this browser still waits for its one-time move to the browser engine. */
export function localSwitchPending(): boolean {
    return safeLocalStorage.getItem(LOCAL_SWITCH_KEY) === null;
}

/** Records the one-time move as done, with or without a change. */
export function markLocalSwitch(): void {
    safeLocalStorage.setItem(LOCAL_SWITCH_KEY, '1');
}

/** The one-time move: this browser compiles locally from now on; the teacher may switch back. A browser without a stored choice compiled on the server under the old default, so it counts as moved too. @returns whether anything changed for this browser. */
export function switchToLocalOnce(): boolean {
    markLocalSwitch();
    if (safeLocalStorage.getItem(LATEX_KEY) === 'local') return false;
    storagePolicyStore.updateSetting('latexCompilation', 'local');
    return true;
}

/** Whether this browser still waits for its one-time move to the server engine (low-memory devices only). */
export function serverMovePending(): boolean {
    return safeLocalStorage.getItem(LOW_MEMORY_SERVER_KEY) === null;
}

/** The one-time move of a low-memory device to the server engine (the browser engine needs about 0.8 GB, more than an iPad tab may use); it also settles the local move, so its dialog never shows. */
export function moveToServerOnce(): void {
    safeLocalStorage.setItem(LOW_MEMORY_SERVER_KEY, '1');
    markLocalSwitch();
    storagePolicyStore.updateSetting('latexCompilation', 'server');
}

/** True when grading results (students, submissions, scores) live in IndexedDB, i.e. in `hybrid` mode. */
export function resultsAreLocal(): boolean {
    return get(storagePolicyStore).storageMode === 'hybrid';
}
