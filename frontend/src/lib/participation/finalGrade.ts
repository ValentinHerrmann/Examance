/** The final participation grade as a dropdown (issue #389): its options on the item's scale and the stored grade as one of them. Pure: no stores, i18n or repositories. */
import type { GradeEntryRecord, GradeItemRecord, GradeTendency, GradingScheme } from '#lib/db/schema';
import { formatGrade, itemScale, pickerModel, tendencyAllowed, type Mark } from '#lib/gradebook/scales';

export interface GradeOption {
  key: string;
  label: string;
  mark: Mark;
}

/** An option key: value and tendency, so "2" and "2+" differ. */
export const markKey = (m: Pick<Mark, 'value' | 'tendency'>): string => (m.value === undefined ? '' : `${m.value}${m.tendency ?? ''}`);

/** Every whole grade on the item's scale (1, 2+, 2, 2- … where the scheme uses tendencies; 15 … 0 points); none for symbol and raw-point items, which a dropdown does not serve. */
export function gradeOptions(item: Pick<GradeItemRecord, 'scale' | 'convertFrom'>, scheme: Pick<GradingScheme, 'scale' | 'tendencies' | 'symbols'>): GradeOption[] {
  const model = pickerModel(itemScale(item, scheme), scheme);
  if (model.kind === 'points') return model.groups.flat().map((value) => ({ key: markKey({ value }), label: String(value), mark: { value } }));
  if (model.kind !== 'grades') return [];
  return model.digits.flatMap((digit) => {
    const tendencies: (GradeTendency | undefined)[] = model.tendencies ? ['+', undefined, '-'] : [undefined];
    return tendencies.filter((t) => !t || tendencyAllowed(digit, t)).map((tendency) => ({ key: markKey({ value: digit, tendency }), label: formatGrade(digit, tendency), mark: { value: digit, tendency } }));
  });
}

/** The options with the stored grade among them: a taken-over decimal ("2.33") that is no whole grade comes first. */
export function withStored(options: readonly GradeOption[], entry: Pick<GradeEntryRecord, 'value' | 'tendency'> | undefined): GradeOption[] {
  if (entry?.value === undefined) return [...options];
  const key = markKey(entry);
  if (options.some((o) => o.key === key)) return [...options];
  return [{ key, label: formatGrade(entry.value, entry.tendency), mark: { value: entry.value, tendency: entry.tendency } }, ...options];
}
