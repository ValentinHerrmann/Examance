import type { TranslationKey } from '#lib/i18n';
import type { ModuleName } from '#lib/stores/capabilities';
import type { StorageMode } from '#lib/stores/storagePolicy';
import { ADMIN_HOME } from '#lib/stores/navigationStore';

export interface MainNavLink {
    href: string;
    labelKey: TranslationKey;
}

const TEACHING_LINKS: (MainNavLink & { needs?: ModuleName })[] = [
    { href: '/', labelKey: 'nav.home' },
    { href: '/courses', labelKey: 'nav.courses', needs: 'courses' },
    { href: '/exams', labelKey: 'nav.dashboard' },
    { href: '/exercises', labelKey: 'nav.exerciseLibrary' },
    { href: '/rubrics', labelKey: 'nav.rubrics', needs: 'criterion_sheets' },
    { href: '/analytics', labelKey: 'nav.analytics', needs: 'analytics' },
];

/** The main sections, the one list behind the navbar and the phone drawer; admins manage users only (issue #58), switched-off modules leave theirs out (issue #219). */
export function mainNavLinks(admin: boolean, moduleOn: (name: ModuleName) => boolean): MainNavLink[] {
    if (admin) return [{ href: ADMIN_HOME, labelKey: 'nav.userManagement' }];
    return TEACHING_LINKS.filter((link) => !link.needs || moduleOn(link.needs));
}

/** Whether the main link *href* is the section of *path*; an exam's own pages belong to the exam list. */
export function isNavActive(href: string, path: string): boolean {
    if (href === '/') return path === '/';
    return href === '/exams' ? path.startsWith('/exam') : path.startsWith(href);
}

type IndicatorKeys = { label: TranslationKey; title: TranslationKey };

/** The navbar's and drawer's data-place indicator. */
export const DATA_PLACE_KEYS: Record<StorageMode, IndicatorKeys> = {
    'all-server': { label: 'nav.dataServer', title: 'storagePolicy.allServerTitle' },
    hybrid: { label: 'nav.dataHybrid', title: 'storagePolicy.hybridTitle' },
};

/** The navbar's and drawer's LaTeX-engine indicator. */
export const LATEX_PLACE_KEYS: Record<'local' | 'server', IndicatorKeys> = {
    local: { label: 'nav.latexLocalShort', title: 'nav.latexLocalTitle' },
    server: { label: 'nav.latexServerShort', title: 'nav.latexServerTitle' },
};
