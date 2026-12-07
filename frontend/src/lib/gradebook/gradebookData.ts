/** Loading and writing one course's gradebook (issue #375, docs/dev/gradebook.md): stored items, grades, the course's exams as generated items with their live grades, and the writes the gradebook page makes. */
import type { CourseRecord, CourseScale, ExamRecord, GradeEntryRecord, GradeItemRecord, GradeItemType, GradingScheme, RubricCell, RubricContent } from '#lib/db/schema';
import { getPresetCutoffs } from '#lib/analytics/gradingKey';
import { ApiError } from '#lib/api/client';
import { loadRoster, membersOf, type CourseMember, type RosterData } from '#lib/courses/courseRoster';
import { loadResults } from '#lib/export/examExport';
import { loadExamCompileContext } from '#lib/grading/omrTemplatePrep';
import { examRepository } from '#lib/repositories/examRepository';
import { gradeEntryRepository, gradeItemRepository } from '#lib/repositories/gradebookRepository';
import { participationNoteRepository } from '#lib/repositories/participationRepository';
import { courseRepository, rosterStudentRepository } from '#lib/repositories/rosterRepository';
import { newTrashGroup } from '#lib/trash/group';
import { examGradeValues, type ExamGrades } from './examGrades';
import { examItemId, finalItemId } from './itemIds';
import { convert, convertMark, entryValue, followsCourseScale, isCourseScale, itemScale, targetScale } from './scales';
import { defaultCategory, examCategory, termOf } from './schemes';
import { hasCells, rubricMax, rubricValue } from './rubrics';
import type { ValueOf } from './averages';
import { columnDate, type SheetPlan } from './sheetPlan';

export interface GradebookData {
  course: CourseRecord;
  roster: RosterData;
  members: CourseMember[];
  /** Stored items plus one generated item per linked exam (stored once its settings change). */
  items: GradeItemRecord[];
  /** Ids of items that exist in storage; the others are generated. */
  stored: ReadonlySet<string>;
  entries: GradeEntryRecord[];
  exams: ExamRecord[];
}

/** "20.05.2026" (the printed date) as ISO; null when it is no such date. */
export function isoFromDatum(datum: string | undefined): string | null {
  const m = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(datum ?? '');
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

/** The item of a linked exam: its stored settings, else defaults; title and date always come from the exam, so moving the exam moves it between terms. */
async function examItem(courseId: string, exam: ExamRecord, stored: Map<string, GradeItemRecord>, scheme: GradingScheme | undefined): Promise<GradeItemRecord> {
  const id = await examItemId(courseId, exam.id);
  const own = stored.get(id);
  // Until the teacher confirms it (`ExamCategoryPrompt`), a linked exam counts where its testart puts it.
  return {
    ...(own ?? { id, courseId, categoryId: scheme ? examCategory(exam.testart, scheme) : undefined }),
    type: 'exam',
    examId: exam.id,
    title: exam.title,
    date: isoFromDatum(exam.datum) ?? exam.createdAt?.slice(0, 10),
  };
}

/** Everything the gradebook page shows except the exam grades (`loadExamGrades`). */
export function loadGradebook(courseId: string, key: CryptoKey | null): Promise<GradebookData | null> {
  return readGradebook(courseId, key, true);
}

async function readGradebook(courseId: string, key: CryptoKey | null, resume: boolean): Promise<GradebookData | null> {
  const [roster, allExams, storedItems, entries] = await Promise.all([
    loadRoster(key),
    examRepository.getAll(key),
    gradeItemRepository.getByCourse(courseId, key),
    gradeEntryRepository.getByCourse(courseId, key),
  ]);
  const course = roster.courses.find((c) => c.id === courseId);
  if (!course) return null;
  if (resume && course.gradingScheme && storedItems.some((i) => i.convertFrom)) {
    // A scale change stopped half-way: finish it, then read again once (a queued offline write would still read as marked and loop).
    await finishScaleConversion(storedItems, entries, course.gradingScheme, key);
    return readGradebook(courseId, key, false);
  }
  const exams = allExams.filter((e) => e.courseId === courseId);
  const byId = new Map(storedItems.map((i) => [i.id, i]));
  const examItems = await Promise.all(exams.map((exam) => examItem(courseId, exam, byId, course.gradingScheme)));
  const generated = new Set(examItems.map((i) => i.id));
  // An exam item whose exam left the course stays stored but out of sight.
  const rest = storedItems.filter((i) => !generated.has(i.id) && i.type !== 'exam');
  return { course, roster, members: membersOf(courseId, roster), items: [...examItems, ...rest], stored: new Set(byId.keys()), entries, exams };
}

/** The live grades of each exam in the course's scale; an exam that fails to load is reported by id, the rest still show. */
export async function loadExamGrades(exams: readonly ExamRecord[], scheme: GradingScheme, key: CryptoKey | null): Promise<{ grades: Map<string, ExamGrades>; failed: string[] }> {
  const grades = new Map<string, ExamGrades>();
  const failed: string[] = [];
  await Promise.all(
    exams.map(async (exam) => {
      try {
        const ctx = await loadExamCompileContext(exam.id, key);
        if (!ctx) throw new Error('exam not found');
        const results = await loadResults({ ...ctx, key });
        grades.set(exam.id, examGradeValues(results.rows, results.students, ctx.exam.gradingKey, scheme.scale));
      } catch {
        failed.push(exam.id);
      }
    })
  );
  return { grades, failed };
}

/** Each student's value on each item in the course's scale: stored grades through the scale, exam items from the exam's live grades (provisional ones do not count). */
export function valueLookup(data: Pick<GradebookData, 'items' | 'entries'>, scheme: GradingScheme, examGrades: ReadonlyMap<string, ExamGrades>): ValueOf {
  const items = new Map(data.items.map((i) => [i.id, i]));
  const values = new Map<string, number | null>();
  for (const entry of data.entries) {
    const item = items.get(entry.itemId);
    if (item && item.type !== 'exam') values.set(`${entry.itemId}|${entry.studentId}`, entryValue(entry, item, scheme));
  }
  return (itemId, studentId) => {
    const item = items.get(itemId);
    if (item?.type === 'exam' && item.examId) {
      const grade = examGrades.get(item.examId)?.byStudent.get(studentId);
      return grade && !grade.provisional ? grade.value : null;
    }
    return values.get(`${itemId}|${studentId}`) ?? null;
  };
}

/** The stored grades a course-scale change would convert. */
export function gradesToConvert(data: Pick<GradebookData, 'items' | 'stored' | 'entries'>): number {
  const converted = new Set(data.items.filter((i) => data.stored.has(i.id) && followsCourseScale(i)).map((i) => i.id));
  return data.entries.filter((e) => converted.has(e.itemId) && typeof e.value === 'number').length;
}

/** Saves the scheme onto the re-read stored course (`courseRepository.update`, so a stale copy never wipes seating plans); a new scale converts the stored grades: items are marked with the old scale first, so an interrupted run resumes in `loadGradebook`. */
export async function saveScheme(course: CourseRecord, scheme: GradingScheme, key: CryptoKey | null, data?: Pick<GradebookData, 'items' | 'stored' | 'entries'>): Promise<CourseRecord> {
  const from = course.gradingScheme?.scale;
  const pinned: GradeItemRecord[] = [];
  if (data && from && from !== scheme.scale) {
    for (const item of data.items.filter((i) => data.stored.has(i.id) && followsCourseScale(i) && !i.convertFrom)) {
      const marked = { ...item, convertFrom: from };
      await gradeItemRepository.save(marked, key); // NOSONAR: one at a time, before the scheme changes
      pinned.push(marked);
    }
  }
  const next = await courseRepository.update(course, (stored) => ({ ...stored, gradingScheme: scheme }), key);
  if (data) await finishScaleConversion([...pinned, ...data.items.filter((i) => i.convertFrom)], data.entries, scheme, key);
  return next;
}

/** Converts the grades of items still marked with an old scale to their target scale, then clears the mark; each grade records its target, so a resumed run skips the ones already done. Returns all grades as they are now. */
async function finishScaleConversion(items: readonly GradeItemRecord[], entries: readonly GradeEntryRecord[], scheme: GradingScheme, key: CryptoKey | null): Promise<GradeEntryRecord[]> {
  let now = [...entries];
  for (const item of items) {
    const from = item.convertFrom;
    if (!from) continue;
    const to = targetScale(item, scheme);
    if (isCourseScale(to)) {
      for (const entry of now.filter((e) => e.itemId === item.id && (typeof e.value === 'number' || hasCells(e.criteria)) && e.convertedTo !== to)) {
        const converted = { ...entry, ...convertEntry(entry, item, from, to, scheme.tendencies), convertedTo: to, takenFrom: undefined };
        await gradeEntryRepository.save(converted, key); // NOSONAR: one at a time, each marked as done
        now = now.map((e) => (e === entry ? converted : e));
      }
    }
    await gradeItemRepository.save({ ...item, convertFrom: undefined }, key); // NOSONAR: as above
  }
  return now;
}

/** A grade on the other course scale: criterion-sheet rows too, so the next row edit does not mix scales; a result that follows its rows is computed again from them. */
export function convertEntry(entry: GradeEntryRecord, item: GradeItemRecord, from: CourseScale, to: CourseScale, tendencies: boolean): Pick<GradeEntryRecord, 'value' | 'tendency' | 'criteria'> {
  if (!entry.criteria || !item.rubric) return { ...convertMark(entry, from, to, tendencies), criteria: entry.criteria };
  const criteria = Object.fromEntries(
    Object.entries(entry.criteria).map(([rowId, cell]) => [rowId, typeof cell.value === 'number' ? { ...cell, value: Math.round(convert(cell.value, from, to) * 100) / 100 } : cell])
  );
  if (entry.override) return { ...convertMark(entry, from, to, tendencies), criteria };
  return { value: rubricEntryValue(item, criteria, undefined), tendency: undefined, criteria };
}

/** Whether an item may move from one scale to another: freely without grades, with grades only between grades and 0–15 points, which are converted. */
export function scaleChangeAllowed(before: GradeItemRecord, after: Pick<GradeItemRecord, 'scale'>, scheme: GradingScheme, entries: readonly GradeEntryRecord[]): boolean {
  const from = targetScale(before, scheme);
  const to = targetScale(after, scheme);
  if (from === to || !entries.some((e) => e.itemId === before.id && (e.value !== undefined || e.symbol))) return true;
  return isCourseScale(from) && isCourseScale(to);
}

/** Saves an item; a stored item whose scale moves between grades and 0–15 points has its grades converted (marked first, so an interrupted run resumes in `loadGradebook`). Returns all grades as they are now. */
export async function saveGradeItem(next: GradeItemRecord, before: GradeItemRecord | undefined, scheme: GradingScheme, entries: readonly GradeEntryRecord[], key: CryptoKey | null): Promise<GradeEntryRecord[]> {
  const from = before ? itemScale(before, scheme) : undefined;
  const to = targetScale(next, scheme);
  if (!before || !from || from === to || !isCourseScale(from) || !isCourseScale(to)) {
    await gradeItemRepository.save(next, key);
    return [...entries];
  }
  const marked = { ...next, convertFrom: from };
  await gradeItemRepository.save(marked, key);
  return finishScaleConversion([marked], entries, scheme, key);
}

/** A fresh item of *type* dated *date* with the scheme's defaults (category, term, course scale, weight 1); stored with its first grade. */
export function newGradeItem(courseId: string, type: GradeItemType, title: string, scheme: GradingScheme, date: string): GradeItemRecord {
  return { id: crypto.randomUUID(), courseId, type, title, date, termId: termOf(date, scheme.terms), categoryId: defaultCategory(type, scheme), weight: 1 };
}

/** The final-grade item of a term, generated until its first grade. */
export async function finalItem(courseId: string, termId: string, name: string, items: readonly GradeItemRecord[]): Promise<GradeItemRecord> {
  const id = await finalItemId(courseId, termId);
  return items.find((i) => i.id === id) ?? { id, courseId, type: 'final', termId, title: name };
}

/** A deep copy of plain JSON data; unlike structuredClone it also takes a Svelte state proxy. */
const plainCopy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** The items of one use of a criterion sheet (issue #387): one per grade of the sheet, sharing a `rubricGroup`, titled by the grade when the sheet has several. Points sheets are raw points with the sheet's maximum. */
export function newRubricItems(courseId: string, type: GradeItemType, sheet: { id: string; name: string; content: RubricContent }, scheme: GradingScheme, date: string): GradeItemRecord[] {
  const group = crypto.randomUUID();
  const content = plainCopy(sheet.content);
  return content.grades.map((grade) => {
    const title = content.grades.length > 1 ? `${sheet.name}: ${grade.title}` : sheet.name;
    const base = newGradeItem(courseId, type, title, scheme, date);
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

/** A use's columns for another sheet, or the newer version of its sheet (issue #387): one per grade, keeping ids, settings, a title set by hand and the plan by position; columns past the new sheet's grades come back as `removed`. */
export function resheetItems(items: readonly GradeItemRecord[], sheet: { id: string; name: string; content: RubricContent }, scheme: GradingScheme): { items: GradeItemRecord[]; removed: GradeItemRecord[] } {
  const first = items[0];
  if (!first) return { items: [], removed: [] };
  const autoTitle = (item: GradeItemRecord) => {
    const r = item.rubric;
    const grade = r?.content.grades.find((g) => g.id === r.gradeId);
    return r && r.content.grades.length > 1 ? `${r.sheetName}: ${grade?.title ?? ''}` : r?.sheetName;
  };
  const fresh = newRubricItems(first.courseId, first.type ?? 'presentation', sheet, scheme, first.date ?? '');
  const next = fresh.map((template, i) => {
    const old = items[i] ?? first;
    const keep = items[i] ? { id: old.id, title: old.title === autoTitle(old) ? template.title : old.title, excluded: old.excluded, weight: old.weight, gradingKey: template.gradingKey && (old.gradingKey ?? template.gradingKey) } : {};
    return { ...template, ...keep, categoryId: old.categoryId, termId: old.termId, date: old.date, rubricGroup: first.rubricGroup, teams: first.teams, schedule: first.schedule };
  });
  return { items: next, removed: items.slice(fresh.length) };
}

/** The plan belongs to one use of a sheet: every column gets the same groups and slots, and the first presentation day as its date; only changed items are written. Returns the items as they are now. */
export async function saveSheetPlan(items: readonly GradeItemRecord[], plan: SheetPlan, key: CryptoKey | null): Promise<GradeItemRecord[]> {
  const date = columnDate(plan.schedule);
  const out: GradeItemRecord[] = [];
  for (const item of items) {
    const next: GradeItemRecord = { ...item, teams: plan.teams.length ? plainCopy(plan.teams) : undefined, schedule: plan.schedule.length ? plainCopy(plan.schedule) : undefined, date: date ?? item.date };
    if (JSON.stringify([next.teams, next.schedule, next.date]) === JSON.stringify([item.teams, item.schedule, item.date])) {
      out.push(item);
      continue;
    }
    await gradeItemRepository.save(next, key); // NOSONAR: one item at a time
    out.push(next);
  }
  return out;
}

/** The result a rubric entry stores in `value`: the typed override, or what its rows give. */
export function rubricEntryValue(item: GradeItemRecord, criteria: Readonly<Record<string, RubricCell>> | undefined, override: number | undefined): number | undefined {
  if (override !== undefined) return override;
  if (!item.rubric) return undefined;
  return rubricValue(item.rubric.content, item.rubric.gradeId, criteria) ?? undefined;
}

/** Writes a grade (and its item first while it is only generated); an empty mark deletes the stored grade, and a mark without `takenFrom` clears it. Returns the grade as stored, or null when removed. */
export async function saveMark(
  item: GradeItemRecord,
  stored: ReadonlySet<string>,
  studentId: string,
  mark: Pick<GradeEntryRecord, 'value' | 'symbol' | 'tendency' | 'takenFrom' | 'note' | 'criteria' | 'override'>,
  current: GradeEntryRecord | undefined,
  key: CryptoKey | null
): Promise<GradeEntryRecord | null> {
  const criteria = mark.criteria && hasCells(mark.criteria) ? mark.criteria : undefined;
  const empty = mark.value === undefined && !mark.symbol && !mark.note && !criteria;
  if (empty) {
    if (current) await gradeEntryRepository.delete(current.id, { group: newTrashGroup() });
    return null;
  }
  if (!stored.has(item.id)) await gradeItemRepository.save(item, key);
  const entry: GradeEntryRecord = { ...(current ?? { id: crypto.randomUUID(), itemId: item.id, studentId }), value: mark.value, symbol: mark.symbol, tendency: mark.tendency, note: mark.note, takenFrom: mark.takenFrom, criteria, override: mark.override || undefined, fromTeam: undefined, convertedTo: undefined };
  try {
    await gradeEntryRepository.save(entry, key);
    return entry;
  } catch (err) {
    if (!(err instanceof ApiError && err.code === 'ERR_GRADE_ENTRY_EXISTS')) throw err;
    // This view missed a grade stored meanwhile (another tab, a lost response): write onto it.
    const stored = (await gradeEntryRepository.getByCourse(item.courseId, key)).find((e) => e.itemId === item.id && e.studentId === studentId);
    if (!stored) throw err;
    const moved = moveOntoStored(entry, stored, { note: mark.note, criteria });
    await gradeEntryRepository.save(moved, key);
    return moved;
  }
}

/** A mark written onto a grade this view missed: its own fields on the stored entry, which keeps its note and criterion rows unless this mark sets them. */
export function moveOntoStored(entry: GradeEntryRecord, stored: GradeEntryRecord, sets: Pick<GradeEntryRecord, 'note' | 'criteria'>): GradeEntryRecord {
  return { ...stored, value: entry.value, symbol: entry.symbol, tendency: entry.tendency, takenFrom: entry.takenFrom, override: entry.override, note: sets.note ?? stored.note, criteria: sets.criteria ?? stored.criteria, fromTeam: undefined, convertedTo: undefined };
}

/** The scheme symbols a course's grades or live participation notes still use: deleting one would orphan them. */
export async function symbolsInUse(courseId: string, key: CryptoKey | null): Promise<Set<string>> {
  const [entries, notes] = await Promise.all([gradeEntryRepository.getByCourse(courseId, key), participationNoteRepository.getByCourse(courseId, key)]);
  return new Set([...entries.map((e) => e.symbol), ...notes.filter((n) => !n.deletedAt).map((n) => n.symbol)].filter((s): s is string => !!s));
}

/** Rewrites the grades and participation notes (with their history) of a course that use a renamed symbol; each record maps by its stored text once, so swapped names stay right. Runs before the scheme is saved, so a stopped run leaves nothing under a name the saved scheme lacks for long: saving again finishes it. */
export async function renameSymbols(courseId: string, renames: ReadonlyMap<string, string>, key: CryptoKey | null): Promise<void> {
  if (!renames.size) return;
  const to = (symbol: string | undefined) => (symbol && renames.get(symbol)) || symbol;
  const [entries, notes] = await Promise.all([gradeEntryRepository.getByCourse(courseId, key), participationNoteRepository.getByCourse(courseId, key)]);
  for (const entry of entries) {
    if (entry.decryptFailed || to(entry.symbol) === entry.symbol) continue;
    await gradeEntryRepository.save({ ...entry, symbol: to(entry.symbol) }, key); // NOSONAR: one grade at a time
  }
  for (const note of notes) {
    if (note.decryptFailed) continue;
    const history = note.history?.map((v) => ({ ...v, symbol: to(v.symbol) }));
    if (to(note.symbol) === note.symbol && JSON.stringify(history) === JSON.stringify(note.history)) continue;
    await participationNoteRepository.save({ ...note, symbol: to(note.symbol), history }, key, { expectedUpdatedAt: note.updatedAt }); // NOSONAR: one note at a time
  }
}

/** Stores the Artemis logins a team import learned (student id → login), so the next import and export use them. */
export async function saveArtemisLogins(members: readonly CourseMember[], logins: ReadonlyMap<string, string>, key: CryptoKey | null): Promise<void> {
  for (const m of members) {
    const login = logins.get(m.student.id);
    if (login && m.student.artemisLogin !== login) await rosterStudentRepository.save({ ...m.student, artemisLogin: login }, key); // NOSONAR: one student at a time
  }
}
