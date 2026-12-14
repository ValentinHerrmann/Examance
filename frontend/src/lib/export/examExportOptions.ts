import type { ExportOption } from '#lib/components/export/ExportOptionsModal.svelte';
import type { ExamVersion } from '#lib/db/schema';
import type { TranslationKey, TranslationVars } from '#lib/i18n';

/** Option keys of the per-version tiles: with several versions, the LaTeX and PDF parts cover only the ticked ones (none ticked: all, #405). */
export const EXPORT_VERSION_PREFIX = 'version:';

/** Whether a part (not just a version tile) is selected: version tiles alone would export an empty ZIP. */
export const hasExportPart = (selected: ReadonlySet<string>): boolean => [...selected].some((k) => !k.startsWith(EXPORT_VERSION_PREFIX));

/** The versions whose tile is ticked; none ticked means all. */
export function pickVersions<T extends { id: string }>(all: readonly T[], selected: ReadonlySet<string>): T[] {
    const wanted = all.filter((v) => selected.has(EXPORT_VERSION_PREFIX + v.id));
    return wanted.length ? wanted : [...all];
}

/** The parts of an exam's raw export (modal and Archive tab); `tr` is the reactive `$t` of the caller, so a language switch updates the labels. Without `scans` (app module, issue #219) there are no graded papers to export. */
export function examExportOptions(withheld: boolean, tr: (key: TranslationKey, params?: TranslationVars) => string, versions: readonly ExamVersion[] = [], scans = true): ExportOption[] {
    const versionTiles: ExportOption[] =
        versions.length > 1
            ? versions.map((v) => ({
                  key: EXPORT_VERSION_PREFIX + v.id,
                  label: tr(v.kind === 'retake' ? 'versions.retake' : 'versions.group', { label: v.label }),
                  hint: tr('export.exam.options.versionHint'),
                  disabled: withheld,
              }))
            : [];
    const graded: ExportOption[] = scans
        ? [
              { key: 'graded', label: tr('export.exam.options.graded'), hint: tr('export.exam.options.gradedHint') },
              { key: 'gradedCombined', label: tr('export.exam.options.gradedCombined'), hint: tr('export.exam.options.gradedCombinedHint') },
          ]
        : [];
    return [
        ...graded,
        {
            key: 'latex',
            label: tr('export.exam.options.latex'),
            hint: withheld ? tr('export.exam.options.withheld') : tr('export.exam.options.latexHint'),
            disabled: withheld,
        },
        {
            key: 'pdf',
            label: tr('export.exam.options.pdf'),
            hint: withheld ? tr('export.exam.options.withheld') : tr('export.exam.options.pdfHint'),
            disabled: withheld,
        },
        { key: 'summary', label: tr('export.exam.options.summary'), hint: tr('export.exam.options.summaryHint') },
        { key: 'csv', label: tr('export.exam.options.csv'), hint: tr('export.exam.options.csvHint') },
        ...versionTiles,
    ];
}
