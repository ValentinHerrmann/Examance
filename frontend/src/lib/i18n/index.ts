import { derived, get, writable } from 'svelte/store';
import { safeLocalStorage } from '#lib/utils/storage';
import type { Locale, TranslationKey, TranslationVars, Translations } from './types';

export type { Locale, TranslationKey, TranslationVars, Translations };

const STORAGE_KEY = 'bg_locale';

export const LOCALES: readonly Locale[] = ['de', 'en'];

/** Native language names, deliberately not translated. */
export const LOCALE_LABELS: Record<Locale, string> = {
    de: 'Deutsch',
    en: 'English',
};

/** One lazy chunk per language (#422): only the active catalog is downloaded. */
const loaders: Record<Locale, () => Promise<Translations>> = {
    de: () => import('./de').then((m) => m.de),
    en: () => import('./en').then((m) => m.en),
};

const catalogs: Partial<Record<Locale, Translations>> = {};
const pending: Partial<Record<Locale, Promise<void>>> = {};

/** Loads a catalog once; a failed load (offline, stale chunk) is retried on the next call. */
export function loadLocale(lang: Locale): Promise<void> {
    if (catalogs[lang]) return Promise.resolve();
    pending[lang] ??= loaders[lang]().then(
        (catalog) => {
            catalogs[lang] = catalog;
        },
        (err: unknown) => {
            delete pending[lang];
            throw err;
        }
    );
    return pending[lang];
}

function isLocale(value: unknown): value is Locale {
    return value === 'de' || value === 'en';
}

/** Saved choice wins; otherwise follow the browser. Read synchronously at module init so the very first paint is already in the right language. */
export function detectLocale(): Locale {
    const saved = safeLocalStorage.getItem(STORAGE_KEY);
    if (isLocale(saved)) return saved;
    try {
        if (navigator.language?.toLowerCase().startsWith('de')) return 'de';
    } catch {
        // No navigator (SSR, worker) — fall through to the default.
    }
    return 'en';
}

function resolve(catalog: Translations | undefined, key: string): string | undefined {
    let node: unknown = catalog;
    for (const segment of key.split('.')) {
        if (typeof node !== 'object' || node === null) return undefined;
        node = (node as Record<string, unknown>)[segment];
    }
    return typeof node === 'string' ? node : undefined;
}

/** Fills `{name}`; `{name|Abgabe|Abgaben}` picks the first form for exactly 1 and the second otherwise (also for a formatted "1.000"). */
function interpolate(template: string, vars?: TranslationVars): string {
    if (!vars) return template;
    return template.replace(/\{(\w+)(?:\|([^{}|]*)\|([^{}|]*))?\}/g, (match, name: string, one?: string, many?: string) => {
        if (!(name in vars)) return match;
        const value = vars[name];
        if (one !== undefined) return String(value) === '1' ? one : (many ?? '');
        return value === null || value === undefined ? '' : String(value);
    });
}

/** Falls back to German when it is loaded and then to the key itself: a missing translation degrades to readable text instead of an empty label or a crash. */
function lookup(activeLocale: Locale, key: string, vars?: TranslationVars): string {
    const template = resolve(catalogs[activeLocale], key) ?? resolve(catalogs.de, key) ?? key;
    return interpolate(template, vars);
}

function lookupOptional(activeLocale: Locale, key: string, vars?: TranslationVars): string | undefined {
    const template = resolve(catalogs[activeLocale], key) ?? resolve(catalogs.de, key);
    return template === undefined ? undefined : interpolate(template, vars);
}

/** The preferred language, retried once, then the other one; if none loads the app still starts and shows keys (a stale deploy reloads through app.html). */
async function bootLocale(preferred: Locale): Promise<Locale> {
    const other: Locale = preferred === 'de' ? 'en' : 'de';
    for (const lang of [preferred, preferred, other]) {
        try {
            await loadLocale(lang);
            return lang;
        } catch {
            // Next attempt.
        }
    }
    return preferred;
}

// Top-level await: every importer (the root layout first) renders only once the active catalog is there, so the first paint is never a key.
const initial = await bootLocale(detectLocale());

export const locale = writable<Locale>(initial);

/** Loads the catalog before switching, so no frame shows keys; on a failed load the language stays and the error propagates. */
export async function setLocale(next: Locale): Promise<void> {
    await loadLocale(next);
    safeLocalStorage.setItem(STORAGE_KEY, next);
    locale.set(next);
}

/** Flip between the two supported languages. */
export function toggleLocale(): Promise<void> {
    return setLocale(get(locale) === 'de' ? 'en' : 'de');
}

/** Reactive translator for markup: `{$t('common.cancel')}`. */
export const t = derived(
    locale,
    ($locale) =>
        (key: TranslationKey, vars?: TranslationVars): string =>
            lookup($locale, key, vars)
);

/** Reactive counterpart of `translateOptional` for markup: yields `undefined` when the runtime key has no catalog entry. */
export const tOptional = derived(
    locale,
    ($locale) =>
        (key: string, vars?: TranslationVars): string | undefined =>
            lookupOptional($locale, key, vars)
);

/** Imperative translator for plain modules, event handlers and `askConfirm`/`askText`/`tellUser` messages. */
export function translate(key: TranslationKey, vars?: TranslationVars): string {
    return lookup(get(locale), key, vars);
}

/** Translator for text in a fixed language whatever the UI shows, e.g. a message to students; the caller must `await loadLocale(lang)` first: it throws otherwise, so students never get raw keys or silent German. */
export function translateIn(lang: Locale, key: TranslationKey, vars?: TranslationVars): string {
    if (!catalogs[lang]) throw new Error(`i18n: translateIn('${lang}') before loadLocale('${lang}')`);
    return lookup(lang, key, vars);
}

/** Translate a key that is only known at runtime (e.g. a backend error code), returning `undefined` when no catalog entry exists so the caller can fall back to the server-supplied text. */
export function translateOptional(key: string, vars?: TranslationVars): string | undefined {
    return lookupOptional(get(locale), key, vars);
}
