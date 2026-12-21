import { derived, get } from 'svelte/store';
import { locale } from '#lib/i18n';
import type { Locale } from '#lib/i18n';

/** BCP 47 tags for `Intl`. Decimal comma vs. point and dd.MM.yyyy vs. dd/MM/yyyy both matter in a grading app, so the UI locale drives them explicitly instead of falling back to the browser default. */
const INTL_LOCALE: Record<Locale, string> = {
    de: 'de-DE',
    en: 'en-GB',
};

export function intlLocale(activeLocale: Locale = get(locale)): string {
    return INTL_LOCALE[activeLocale];
}

/** Anything `formatDate` accepts. */
type DateInput = Date | string | number;

function toDate(value: DateInput): Date | null {
    // A bare YYYY-MM-DD is a calendar day: read it as local noon, never UTC midnight (the day before west of UTC).
    const local = typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value;
    const date = local instanceof Date ? local : new Date(local);
    return Number.isNaN(date.getTime()) ? null : date;
}

/** Date only, e.g. `19.08.2026` / `19/08/2026` (*options* picks the parts, e.g. day and month only). Empty string for unparsable input. */
export function formatDate(value: DateInput, activeLocale: Locale = get(locale), options?: Intl.DateTimeFormatOptions): string {
    const date = toDate(value);
    return date ? date.toLocaleDateString(intlLocale(activeLocale), options) : '';
}

/** Date and time, e.g. `19.08.2026, 14:03`. */
export function formatDateTime(value: DateInput, activeLocale: Locale = get(locale)): string {
    const date = toDate(value);
    return date ? date.toLocaleString(intlLocale(activeLocale)) : '';
}

/** Number with locale-correct decimal separator. */
export function formatNumber(
    value: number,
    options: Intl.NumberFormatOptions = {},
    activeLocale: Locale = get(locale)
): string {
    if (!Number.isFinite(value)) return '';
    return new Intl.NumberFormat(intlLocale(activeLocale), options).format(value);
}

/** Percentage, e.g. `62,5 %` / `62.5%`. */
export function formatPercent(
    value: number,
    fractionDigits = 1,
    activeLocale: Locale = get(locale)
): string {
    if (!Number.isFinite(value)) return '';
    return new Intl.NumberFormat(intlLocale(activeLocale), {
        style: 'percent',
        minimumFractionDigits: fractionDigits,
        maximumFractionDigits: fractionDigits,
    }).format(value);
}

/** Reactive formatters for markup: `{$fmt.date(exam.createdAt)}` re-renders when the language is switched. */
export const fmt = derived(locale, ($locale) => ({
    date: (value: DateInput, options?: Intl.DateTimeFormatOptions) => formatDate(value, $locale, options),
    dateTime: (value: DateInput) => formatDateTime(value, $locale),
    number: (value: number, options?: Intl.NumberFormatOptions) => formatNumber(value, options, $locale),
    percent: (value: number, fractionDigits?: number) => formatPercent(value, fractionDigits, $locale),
}));

/** A byte count as "512 B", "34 KB" or "1.5 MB": file sizes and limits in the UI. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
