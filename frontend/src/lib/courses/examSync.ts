/** Takes a course's students into an exam and keeps them in step (issue #374, docs/dev/courses.md): exam rows are copies with their own per-exam pseudonym and a sealed link (`rosterStudentId`) back to the persistent student. Always planned first and shown before anything is written; a past exam is never changed by the course on its own. */

import type { StudentRecord } from '#lib/db/schema';
import { nameKey } from '#lib/lms/contacts';
import { studentRepository } from '#lib/repositories/studentRepository';
import { listedStudent } from '#lib/students/classList';
import { sameExtension } from '#lib/students/timeExtension';
import { newTrashGroup } from '#lib/trash/group';
import { contactOf, isActive, type CourseMember } from './courseRoster';

/** The fields a sync copies from the persistent student onto the exam row. */
const SYNCED = ['studentName', 'studentNumber', 'email', 'mebisId', 'artemisId'] as const;

export interface SyncUpdate {
  row: StudentRecord;
  member: CourseMember;
  /** What changes on the exam row (names of fields, for the preview). */
  fields: string[];
  next: StudentRecord;
}

export interface SyncPlan {
  /** Active members without an exam row. */
  add: CourseMember[];
  /** Exam rows whose course data changed (or that get linked for the first time). */
  update: SyncUpdate[];
  /** Exam rows of students who left the course; removable only without a scan. */
  left: { row: StudentRecord; member: CourseMember; scanned: boolean }[];
  unchanged: number;
}

/** The member an exam row stands for: by its link, else by the same sticker payload, else by an unambiguous name (rows imported before the exam was linked). */
function matchRows(rows: readonly StudentRecord[], members: readonly CourseMember[]): Map<StudentRecord, CourseMember> {
  const byId = new Map(members.map((m) => [m.student.id, m]));
  const bySticker = new Map(members.flatMap((m) => (m.student.stickerRaw ? [[m.student.stickerRaw, m] as const] : [])));
  const byName = new Map<string, CourseMember | null>();
  for (const m of members) {
    const k = nameKey(m.student.studentName);
    if (k) byName.set(k, byName.has(k) ? null : m);
  }
  const taken = new Set<string>();
  const out = new Map<StudentRecord, CourseMember>();
  const claim = (row: StudentRecord, member: CourseMember | null | undefined) => {
    if (!member || taken.has(member.student.id)) return false;
    taken.add(member.student.id);
    out.set(row, member);
    return true;
  };
  const rest = rows.filter((row) => !claim(row, row.rosterStudentId ? byId.get(row.rosterStudentId) : undefined));
  const later = rest.filter((row) => !claim(row, row.pseudonymRaw ? bySticker.get(row.pseudonymRaw) : undefined));
  for (const row of later) claim(row, byName.get(nameKey(row.studentName)));
  return out;
}

/** The exam row with the persistent student's data and the course number; the pseudonym and sticker payload stay. */
function synced(row: StudentRecord, member: CourseMember): SyncUpdate {
  const { student, enrolment } = member;
  const next: StudentRecord = { ...row, rosterStudentId: student.id, fromList: true };
  const fields: string[] = [];
  for (const f of SYNCED) {
    if ((student[f] ?? '') !== (row[f] ?? '')) {
      next[f] = student[f] || undefined;
      fields.push(f);
    }
  }
  if (!sameExtension(student.timeExtension, row.timeExtension)) {
    next.timeExtension = student.timeExtension;
    fields.push('timeExtension');
  }
  if (!!student.largePrint !== !!row.largePrint) {
    next.largePrint = student.largePrint || undefined;
    fields.push('largePrint');
  }
  if (enrolment.classPosition !== undefined && enrolment.classPosition !== row.classPosition) {
    next.classPosition = enrolment.classPosition;
    fields.push('classPosition');
  }
  if (row.rosterStudentId !== student.id) fields.push('link');
  return { row, member, fields, next };
}

/** What taking over or syncing *members* into an exam with *rows* would do. */
export function planExamSync(rows: readonly StudentRecord[], members: readonly CourseMember[], hasSubmission: (row: StudentRecord) => boolean, on?: string): SyncPlan {
  const matched = matchRows(rows, members);
  const plan: SyncPlan = { add: [], update: [], left: [], unchanged: 0 };
  for (const [row, member] of matched) {
    if (!isActive(member.enrolment, on)) {
      plan.left.push({ row, member, scanned: hasSubmission(row) });
      continue;
    }
    const update = synced(row, member);
    if (update.fields.length) plan.update.push(update);
    else plan.unchanged++;
  }
  const present = new Set([...matched.values()].map((m) => m.student.id));
  plan.add = members.filter((m) => isActive(m.enrolment, on) && !present.has(m.student.id));
  return plan;
}

/** Writes a sync plan: new rows get the course's sticker payload (so stickers match across exams), updates are merged onto the stored row, and the chosen left students without a scan go to the trash. */
export async function applyExamSync(examId: string, plan: SyncPlan, removeLeft: ReadonlySet<string>, key: CryptoKey | null): Promise<void> {
  for (const member of plan.add) {
    const { student } = member;
    const row = await listedStudent(examId, contactOf(student), student.stickerRaw);
    await studentRepository.save(synced({ ...row, mebisId: student.mebisId, artemisId: student.artemisId }, member).next, key); // NOSONAR: one row at a time keeps the order and the error report simple
  }
  for (const update of plan.update) await studentRepository.save(update.next, key); // NOSONAR: as above
  const group = newTrashGroup();
  for (const { row, scanned } of plan.left) {
    if (scanned || !removeLeft.has(row.pseudonymHmac)) continue;
    await studentRepository.delete(row, { group }); // NOSONAR: one row at a time, one trash group
  }
}
