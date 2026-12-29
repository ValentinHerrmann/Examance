/** Catalog-driven text matching: specs pass a catalog key (`src/lib/i18n/{en,de}`) and get a case-insensitive SUBSTRING RegExp, so rewording changes tests and app together. Emoji and decorative glyphs are stripped because redesigns turn them into icons; `{placeholders}` use `vars` or become wildcards. */
import { de } from '../../src/lib/i18n/de';
import { en } from '../../src/lib/i18n/en';

export type Locale = 'en' | 'de';
export type Vars = Record<string, string | number>;

const catalogs: Record<Locale, unknown> = { en, de };

/** The locale the whole suite pins the app to unless a test switches it. */
export const DEFAULT_LOCALE: Locale = 'en';

/** Walk a dotted key through a catalog. Throws on a missing key so a typo in a spec fails loudly instead of silently matching an empty string. */
export function rawTemplate(key: string, locale: Locale = DEFAULT_LOCALE): string {
  let node: unknown = catalogs[locale];
  for (const segment of key.split('.')) {
    if (typeof node !== 'object' || node === null) {
      throw new Error(`i18n key "${key}" not found in "${locale}" catalog (stopped at "${segment}")`);
    }
    node = (node as Record<string, unknown>)[segment];
  }
  if (typeof node !== 'string') {
    throw new TypeError(`i18n key "${key}" in "${locale}" catalog is not a string`);
  }
  return node;
}

/** Remove emoji, arrows, check marks and other decorative glyphs, then collapse whitespace. Order matters: glyphs go first so the numbering/`+`/`*` rules see the text that is really left. */
export function stripDecoration(text: string): string {
  return (
    text
      // Emoji (incl. keycaps' pictographs), variation selectors, joiners, tags.
      .replace(/\p{Extended_Pictographic}/gu, ' ')
      .replace(/\u200d|\ufe0e|\ufe0f|\u20e3/g, '') // NOSONAR: a character class trips no-misleading-character-class (joiners, combining mark)
      // Arrows, check/cross marks, dingbats, geometric shapes, "multiply".
      .replace(/[←-⇿✀-➿■-◿☀-⛿×›‹»«•·]/g, ' ')
      // Leading list numbering such as "1. " or "3) ", used by wizard-like labels.
      .replace(/^\s*\d+[.)]\s+/, '')
      // A leading "+" ("+ Add option") is an icon after a redesign.
      .replace(/^\s*\+\s*/, '')
      // Required-field marker ("Name *").
      .trimEnd()
      .replace(/\*$/, '')
      .replaceAll(/\s+/g, ' ')
      .trim()
  );
}

/** Escape a string for literal use inside a RegExp. */
export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
}

/** `{name}` or the plural form `{name|one|many}`. */
const PLACEHOLDER = /\{\w+(?:\|[^{}]*)?\}/;

/** Fill a template's `{name}` and `{name|one|many}` placeholders from `vars`. Placeholders without a value are left in place (the caller turns them into wildcards). */
function substitute(template: string, vars?: Vars): string {
  if (!vars) return template;
  return template.replace(/\{(\w+)(?:\|([^{}|]*)\|([^{}|]*))?\}/g, (match, name: string, one?: string, many?: string) => {
    if (!(name in vars)) return match;
    if (one !== undefined) return String(vars[name]) === '1' ? one : (many ?? '');
    return String(vars[name]);
  });
}

/** The decoration-free text of a catalog entry with `vars` substituted. */
export function text(key: string, vars?: Vars, locale: Locale = DEFAULT_LOCALE): string {
  return stripDecoration(substitute(rawTemplate(key, locale), vars));
}

/** A case-insensitive substring RegExp for a catalog entry. Unresolved `{placeholders}` match any run of characters; literal whitespace is matched flexibly (newlines and repeated spaces in the DOM). */
export function label(key: string, vars?: Vars, locale: Locale = DEFAULT_LOCALE): RegExp {
  const cleaned = stripDecoration(substitute(rawTemplate(key, locale), vars));
  const pieces = cleaned.split(PLACEHOLDER);
  const pattern = pieces
    .map((piece) => escapeRegExp(piece.trim()).replace(/\s+/g, String.raw`\s+`))
    .join('.*?');
  return new RegExp(pattern, 'i');
}

/** Like `label` but anchored: the whole accessible name must match, ignoring non-word edge characters (icons, `*`, `:`). Use where a substring is ambiguous, e.g. "Delete" vs "Delete Submissions". */
export function labelExact(key: string, vars?: Vars, locale: Locale = DEFAULT_LOCALE): RegExp {
  const cleaned = stripDecoration(substitute(rawTemplate(key, locale), vars));
  const pieces = cleaned.split(PLACEHOLDER);
  const pattern = pieces
    .map((piece) => escapeRegExp(piece.trim()).replace(/\s+/g, String.raw`\s+`))
    .join('.*?');
  return new RegExp(String.raw`^\W*${pattern}\W*$`, 'i');
}

/** The "stem" of a label: the text before the first `{placeholder}` or opening parenthesis. "2. Scan Ingestion ({count})" becomes /Scan Ingestion/i. Use it where a counter that is rendered as "(3)" today may become a badge later. */
export function stem(key: string, locale: Locale = DEFAULT_LOCALE): RegExp {
  const cleaned = stripDecoration(rawTemplate(key, locale));
  const head = cleaned.split(/[({]/)[0].trim();
  return new RegExp(escapeRegExp(head).replaceAll(/\s+/g, String.raw`\s+`), 'i');
}

/** Native language names. They live in `lib/i18n/index.ts` (`LOCALE_LABELS`), which cannot be imported here because it uses the `#lib` alias, and they are deliberately not translated, so repeating them is safe. */
export const LOCALE_NATIVE_NAMES: Record<Locale, string> = { de: 'Deutsch', en: 'English' };

/** A RegExp for text that is not a catalog entry (user-entered data). */
export function literal(value: string): RegExp {
  return new RegExp(escapeRegExp(value), 'i');
}
