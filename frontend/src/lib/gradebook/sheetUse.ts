/** One use of a criterion sheet in a course (issue #387, docs/dev/criterion_sheets.md): building its columns, putting the plan on them and a rubric grade's result. Pure: the agent connector builds and edits sheet uses with it too. */
import type { CourseScale, GradeItemRecord, GradeItemType, GradingScheme, RubricCell, RubricContent } from '#lib/db/schema';
import { getPresetCutoffs, wholeGrade } from '#lib/analytics/gradingKey';
import { defaultCategory, termOf } from './schemes';
import { rubricMax, rubricValue } from './rubrics';
import { columnDate, type SheetPlan } from './sheetPlan';
import { plainCopy } from '#lib/utils/plainCopy';

/** A fresh item of *type* dated *date* with the scheme's defaults (category, term in the course starting in *startYear*, course scale, weight 1); stored with its first grade. */
export function newGradeItem(courseId: string, type: GradeItemType, title: string, scheme: GradingScheme, date: string, startYear?: number | null): GradeItemRecord {
  return { id: crypto.randomUUID(), courseId, type, title, date, termId: termOf(date, scheme.terms, startYear), categoryId: defaultCategory(type, scheme), weight: 1 };
}

/** The items of one use of a criterion sheet (issue #387): one per grade of the sheet, sharing a `rubricGroup`, titled by the grade when the sheet has several. Points sheets are raw points with the sheet's maximum. */
export function newRubricItems(courseId: string, type: GradeItemType, sheet: { id: string; name: string; content: RubricContent }, scheme: GradingScheme, date: string, startYear?: number | null): GradeItemRecord[] {
  const group = crypto.randomUUID();
  const content = plainCopy(sheet.content);
  return content.grades.map((grade) => {
    const title = content.grades.length > 1 ? `${sheet.name}: ${grade.title}` : sheet.name;
    const base = newGradeItem(courseId, type, title, scheme, date, startYear);
    const points = content.mode === 'points';
    return {
      ...base,
      scale: points ? 'raw' : undefined,
      maxPoints: points ? rubricMax(content, grade.id) : undefined,
      gradingKey: points && scheme.scale === 'grades' ? { preset: 'linear_50', cutoffs: getPresetCutoffs('linear_50') } : undefined,
      rubric: { sheetId: sheet.id, sheetName: sheet.name, content, gradeId: grade.id },
      rubricGroup: group,
    };
  });
}

/** A use's columns for another sheet, or for (a selective merge of) its own sheet's newer version (issues #387, #437): one per grade, keeping ids, settings, a title set by hand, the plan and weights set for the use. The same sheet matches columns by grade, another by position; columns left over come back as `removed`. */
export function resheetItems(items: readonly GradeItemRecord[], sheet: { id: string; name: string; content: RubricContent }, scheme: GradingScheme): { items: GradeItemRecord[]; removed: GradeItemRecord[] } {
  const first = items[0];
  if (!first) return { items: [], removed: [] };
  const autoTitle = (item: GradeItemRecord) => {
    const r = item.rubric;
    const grade = r?.content.grades.find((g) => g.id === r.gradeId);
    return r && r.content.grades.length > 1 ? `${r.sheetName}: ${grade?.title ?? ''}` : r?.sheetName;
  };
  const sameSheet = first.rubric?.sheetId === sheet.id;
  const rowIds = new Set(sheet.content.grades.flatMap((g) => g.sections.flatMap((s) => s.rows.map((r) => r.id))));
  const fresh = newRubricItems(first.courseId, first.type ?? 'presentation', sheet, scheme, first.date ?? '');
  const used = new Set<string>();
  const next = fresh.map((template, i) => {
    const match = sameSheet ? items.find((it) => it.rubric?.gradeId === template.rubric?.gradeId) : items[i];
    if (match) used.add(match.id);
    const old = match ?? first;
    const adjusted = sameSheet ? old.rubric?.adjusted?.filter((id) => rowIds.has(id)) : undefined;
    const rubric = template.rubric && adjusted?.length ? { ...template.rubric, adjusted } : template.rubric;
    const keep = match ? { id: old.id, title: old.title === autoTitle(old) ? template.title : old.title, excluded: old.excluded, weight: old.weight, gradingKey: template.gradingKey && (old.gradingKey ?? template.gradingKey) } : {};
    return { ...template, ...keep, rubric, categoryId: old.categoryId, termId: old.termId, date: old.date, rubricGroup: first.rubricGroup, teams: first.teams, schedule: first.schedule };
  });
  return { items: next, removed: items.filter((it) => !used.has(it.id)) };
}

/** The result a rubric entry stores in `value`: the typed override, or what its rows give, a grades sheet's as a whole grade on the course *scale* (kept as is while the scale is unknown). */
export function rubricEntryValue(item: GradeItemRecord, criteria: Readonly<Record<string, RubricCell>> | undefined, override: number | undefined, scale: CourseScale | undefined): number | undefined {
  if (override !== undefined) return override;
  if (!item.rubric) return undefined;
  const value = rubricValue(item.rubric.content, item.rubric.gradeId, criteria);
  if (value === null) return undefined;
  return item.rubric.content.mode === 'grades' && scale ? wholeGrade(value, scale) : value;
}

/** The item with the use's plan on it (every column holds the same groups and slots, dated by the first presentation day), or null when nothing changes. */
export function withPlan(item: GradeItemRecord, plan: SheetPlan): GradeItemRecord | null {
  const next: GradeItemRecord = { ...item, teams: plan.teams.length ? plainCopy(plan.teams) : undefined, schedule: plan.schedule.length ? plainCopy(plan.schedule) : undefined, date: columnDate(plan.schedule) ?? item.date };
  return JSON.stringify([next.teams, next.schedule, next.date]) === JSON.stringify([item.teams, item.schedule, item.date]) ? null : next;
}
