import type { ExerciseRecord } from "#lib/db/schema";
import { translate } from "#lib/i18n";

export function getDiffSelectLabel(ex: ExerciseRecord): string {
  const name = ex.name || translate("exercises.untitled");
  const v = ex.version || 1;
  const variantStr = ex.variantKey ? translate("exercises.page.diffSelectVariantSuffix", { key: ex.variantKey }) : "";
  return `${name} (v${v}${variantStr})`;
}
