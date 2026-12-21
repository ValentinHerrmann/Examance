/** Display text of a grading key's grade labels (#495): the keys store German default labels, which other UI languages show translated. */
import { translate, type TranslationKey } from '#lib/i18n';

const DEFAULT_LABELS = {
  'Sehr gut': 'stats.gradeLabels.veryGood',
  Gut: 'stats.gradeLabels.good',
  Befriedigend: 'stats.gradeLabels.satisfactory',
  Ausreichend: 'stats.gradeLabels.sufficient',
  Mangelhaft: 'stats.gradeLabels.poor',
  'Ungenügend': 'stats.gradeLabels.insufficient',
} as const;

/** A stored grade label for display: a German default label in the UI language, any other label as stored; markup passes `$t` so it follows a language switch. Never for what is saved or printed on the exam. */
export function gradeLabelText(label: string, tr: (key: TranslationKey) => string = translate): string {
  const key: TranslationKey | undefined = DEFAULT_LABELS[label as keyof typeof DEFAULT_LABELS];
  return key ? tr(key) : label;
}
