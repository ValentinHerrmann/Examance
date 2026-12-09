// Both catalogs up front, as before #422: component and module tests translate synchronously in either language.
import { LOCALES, loadLocale } from '#lib/i18n';

await Promise.all(LOCALES.map(loadLocale));
