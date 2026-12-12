/** Downloads printed criterion sheets and plans (issue #387) with the labels in the UI language; the drawing lives in the pure `rubricPdf.ts` and `schedulePdf.ts`. */
import { translate, type TranslationKey } from '#lib/i18n';
import { slug } from '#lib/export/zip';
import type { GradeEntryRecord, GradeItemRecord, GradingScheme, RubricCell } from '#lib/db/schema';
import { logExportAction } from '#lib/gdpr/exportAudit';
import { downloadBlob } from '#lib/utils/download';
import { renderRubricPdf, type RubricPdfFonts, type RubricPdfLabels, type RubricPdfSheet } from './rubricPdf';
import { embedUnicodeFonts } from '#lib/pdf/unicodeFont';
import { renderSchedulePdf, type ScheduleDay } from './schedulePdf';
import { entryValue, formatAverage } from './scales';
import { isUnconfirmedAgentEntry } from './agentGrades';
import { slotOf, type PlanRow } from './sheetPlan';
import type { CourseMember } from '#lib/courses/courseRoster';
import { formatDate } from '#lib/utils/format';

function labels(): RubricPdfLabels {
  const l = (key: string) => translate(`rubrics.pdf.${key}` as TranslationKey);
  return {
    criterion: l('criterion'),
    description: l('description'),
    factor: l('factor'),
    weight: l('weight'),
    points: l('points'),
    grade: l('grade'),
    total: l('total'),
    finalGrade: l('finalGrade'),
    student: l('student'),
    comment: l('comment'),
    date: l('date'),
    topic: l('topic'),
    bonus: l('bonus'),
    level: (level) => translate('rubrics.pdf.level', { level }),
    teamMode: (mode) => translate(`rubrics.pdf.teamModes.${mode}` as TranslationKey),
  };
}

/** Liberation Sans, so names and texts keep every letter (ł, „“, −). */
const unicodeFonts: RubricPdfFonts = async (_lib, pdf) => ({ ...(await embedUnicodeFonts(pdf)), safe: (text) => text });

const savePdf = (bytes: Uint8Array, name: string, fallback: string) => downloadBlob(new Blob([bytes as BlobPart], { type: 'application/pdf' }), `${slug(name, fallback)}.pdf`);

/** Renders *sheets* into one PDF and saves it as `<name>.pdf`; with *audit* (sheets holding students' results) the export is audit-logged first. */
export async function downloadRubricPdf(sheets: readonly RubricPdfSheet[], name: string, audit?: { targetId: string; key: CryptoKey | null }): Promise<void> {
  if (audit?.targetId) await logExportAction(audit.targetId, 'PDF', audit.key, 'Criterion sheet export');
  savePdf(await renderRubricPdf(sheets, labels(), unicodeFonts), name, 'criterion_sheet');
}

/** One filled sheet as PDF bytes, for sending it to the student (issue #427). */
export function renderFilledSheetPdf(sheet: RubricPdfSheet): Promise<Uint8Array> {
  return renderRubricPdf([sheet], labels(), unicodeFonts);
}

/** The filled sheets of a sheet use's *students*, one per student, with each grade's rows and result and their slot's date and topic; throws while an AI suggestion among them is unconfirmed (GDPR Art. 22). */
/** The students *ids* as `filledSheets` prints them: name, their slot's date and topic. */
export function sheetStudents(ids: readonly string[], members: readonly CourseMember[], rows: readonly PlanRow[]): { id: string; name: string; date?: string; topic?: string }[] {
  return ids.map((id) => {
    const slot = slotOf(rows, id)?.slot;
    return { id, name: members.find((m) => m.student.id === id)?.student.studentName ?? '', date: slot?.date ? formatDate(slot.date) : undefined, topic: slot?.topic };
  });
}

export function filledSheets(
  items: readonly GradeItemRecord[],
  students: readonly { id: string; name: string; date?: string; topic?: string }[],
  entryOf: (itemId: string, studentId: string) => GradeEntryRecord | undefined,
  scheme: GradingScheme
): RubricPdfSheet[] {
  const sheet = items[0]?.rubric;
  if (!sheet) return [];
  const open = students.filter((s) => items.some((i) => isUnconfirmedAgentEntry(entryOf(i.id, s.id))));
  if (open.length) throw new Error(translate('gradebook.sheetUse.aiBlocked', { names: open.map((s) => s.name).join(', ') }));
  return students.map((s) => {
    const cells: Record<string, Record<string, RubricCell>> = {};
    const results: Record<string, { total?: string; grade?: string }> = {};
    for (const item of items) {
      const entry = entryOf(item.id, s.id);
      const gradeId = item.rubric?.gradeId ?? '';
      cells[gradeId] = entry?.criteria ?? {};
      const course = entry ? entryValue(entry, item, scheme) : null;
      results[gradeId] = { total: entry?.value !== undefined && sheet.content.mode === 'points' ? String(entry.value) : undefined, grade: course === null ? undefined : formatAverage(course) };
    }
    return { title: sheet.sheetName, content: sheet.content, gradeIds: items.map((i) => i.rubric?.gradeId ?? ''), studentName: s.name, date: s.date, topic: s.topic, cells, results };
  });
}

/** Saves the plan of a presentation or project as `<title> plan.pdf`. */
export async function downloadSchedulePdf(title: string, days: readonly ScheduleDay[]): Promise<void> {
  const l = (key: string) => translate(`gradebook.sheetUse.schedulePdf.${key}` as TranslationKey);
  const bytes = await renderSchedulePdf(title, days, { number: l('number'), name: l('name'), members: l('members'), topic: l('topic') });
  savePdf(bytes, `${title} ${l('file')}`, 'schedule');
}
