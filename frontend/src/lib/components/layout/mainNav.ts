import type { TranslationKey } from '#lib/i18n';
import type { ModuleName } from '#lib/stores/capabilities';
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
