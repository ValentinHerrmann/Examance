/** One icon per grade item type, shared by the new-grade picker and the grade table's column headers. */
import { faComments, faEllipsis, faFileLines, faFlask, faLayerGroup, faPersonChalkboard, faQuestion, faStar, faUsersGear, type IconDefinition } from '@fortawesome/free-solid-svg-icons';
import type { GradeItemType } from '#lib/db/schema';

export const ITEM_TYPE_ICONS: Record<GradeItemType, IconDefinition> = {
  oral: faComments,
  presentation: faPersonChalkboard,
  project: faUsersGear,
  abfrage: faQuestion,
  practical: faFlask,
  other: faEllipsis,
  collected: faLayerGroup,
  exam: faFileLines,
  final: faStar,
};
