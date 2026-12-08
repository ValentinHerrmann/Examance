/** Oral participation, read only (issue #389, docs/dev/participation.md "Agent tools"): `participation:read` reads a course's periods, the logged notes and each student's figures and suggested grade, computed as the app does (`notes.ts`). The agent never logs, edits or grades. */
import { z } from 'zod';
import { GRADE_ITEM_CODEC, openRecord, PARTICIPATION_NOTE_CODEC } from '#lib/crypto/recordCodec';
import type { GradingScheme, ParticipationNoteRecord } from '#lib/db/schema';
import { formatGrade } from '#lib/gradebook/scales';
import { isLive, markText, notesInRange, statsByStudent, studentStats } from '#lib/participation/notes';
import { currentPeriod, periodsOf, type PeriodItem } from '#lib/participation/periods';
import { today } from '#lib/courses/enrolment';
import { mapApiToGradeItem, mapApiToParticipationNote, type ItemApi, type NoteApi } from '#lib/repositories/sealedMapping';
import { isMember, loadCourses, loadMembers, schemeOf, type Member } from '../gradebook';
import { answer, idPart, READ_TOOL } from './common';
import { LOCAL_ONLY, requireStudentScope, type StudentContext } from './student';

interface Participation {
  scheme: GradingScheme;
  members: Member[];
  periods: PeriodItem[];
  notes: ParticipationNoteRecord[];
}

async function loadParticipation(ctx: StudentContext, courseId: string): Promise<Participation> {
  const query = `?course_id=${idPart(courseId)}`;
  const [courses, members, items, notes, k] = await Promise.all([
    loadCourses(ctx, ctx.keys),
    loadMembers(ctx, ctx.keys, courseId),
    ctx.api.get<ItemApi[]>(`/gradebook/items${query}`),
    ctx.api.get<NoteApi[]>(`/participation/notes${query}`),
    ctx.keys.get(),
  ]);
  const course = courses.find((c) => c.id === courseId);
  if (!course) throw new Error(`No course ${courseId}. Call courses_list.`);
  const open = { fallbackKeys: k.fallbackKeys };
  const opened = await Promise.all(items.map((row) => openRecord(mapApiToGradeItem(row), k.key, GRADE_ITEM_CODEC, open)));
  return {
    scheme: schemeOf(course),
    members,
    periods: periodsOf(opened.filter((i) => !i.decryptFailed)),
    notes: await Promise.all(notes.map((row) => openRecord(mapApiToParticipationNote(row), k.key, PARTICIPATION_NOTE_CODEC, open))),
  };
}

const periodOut = (p: PeriodItem) => ({ period_id: p.id, title: p.title, from: p.participation.from, to: p.participation.to, min_entries: p.participation.minEntries });

/** Per active student: count, marks and (with a period) the suggested grade; pure, so the tests run it. */
export function summaryOf(data: Pick<Participation, 'scheme' | 'members' | 'notes'>, period: PeriodItem | undefined) {
  const range = period?.participation;
  const stats = statsByStudent(data.notes, data.scheme, range);
  return data.members.filter(isMember).map((m) => {
    const s = stats.get(m.student.id) ?? studentStats([], data.scheme, range);
    const value = s.suggestion?.value;
    return {
      student_id: m.student.id,
      name: m.student.studentName,
      count: s.count,
      marks: s.marks.length ? s.marks : undefined,
      commented: s.commented || undefined,
      suggested_grade: value === null || value === undefined ? undefined : formatGrade(value),
      points: s.suggestion?.points ?? undefined,
      below_minimum: s.suggestion?.belowMin || undefined,
      unreadable_notes: s.unreadable || undefined,
    };
  });
}

export function registerParticipationTools(ctx: StudentContext): void {
  if (!ctx.requested.has('participation:read')) return;
  ctx.server.registerTool(
    'participation_periods',
    { title: 'Participation periods', description: 'The oral participation periods of a course (date range, minimum number of notes), the latest first. The suggested grade of a period counts only notes dated inside it.', inputSchema: { course_id: z.string() }, ...READ_TOOL },
    (args) =>
      answer(ctx, 'participation_periods', async () => {
        requireStudentScope(ctx, 'participation:read');
        return (await loadParticipation(ctx, args.course_id)).periods.map(periodOut);
      }),
  );
  ctx.server.registerTool(
    'participation_notes',
    {
      title: 'Participation notes',
      description: `The logged oral participation notes of a course (lesson date, student, mark, comment), oldest first; erased notes are left out. Read only. ${LOCAL_ONLY}`,
      inputSchema: { course_id: z.string(), from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(), student_id: z.string().optional() },
      ...READ_TOOL,
    },
    (args) =>
      answer(ctx, 'participation_notes', async () => {
        requireStudentScope(ctx, 'participation:read');
        const data = await loadParticipation(ctx, args.course_id);
        const names = new Map(data.members.map((m) => [m.student.id, m.student.studentName]));
        const live = notesInRange(data.notes, { from: args.from ?? '0000-01-01', to: args.to ?? '9999-12-31' }).filter((n) => isLive(n) && (!args.student_id || n.studentId === args.student_id));
        return live
          .sort((a, b) => (a.date ?? '').localeCompare(b.date ?? '') || (a.recordedAt ?? '').localeCompare(b.recordedAt ?? ''))
          .map((n) => ({ date: n.date, student_id: n.studentId, name: names.get(n.studentId), mark: markText(n, data.scheme) || undefined, comment: n.comment || undefined }));
      }),
  );
  ctx.server.registerTool(
    'participation_summary',
    {
      title: 'Participation summary',
      description: `Per active student of the course: number of notes, the marks, and for the period (default: the one running today) the suggested grade as the app computes it. Suggestions are never grades; the teacher sets the final grade in the app. ${LOCAL_ONLY}`,
      inputSchema: { course_id: z.string(), period_id: z.string().optional() },
      ...READ_TOOL,
    },
    (args) =>
      answer(ctx, 'participation_summary', async () => {
        requireStudentScope(ctx, 'participation:read');
        const data = await loadParticipation(ctx, args.course_id);
        const period = currentPeriod(data.periods, args.period_id ?? null, today());
        if (args.period_id && period?.id !== args.period_id) throw new Error(`No participation period ${args.period_id}. Call participation_periods.`);
        return { period: period ? periodOut(period) : undefined, students: summaryOf(data, period) };
      }),
  );
}
