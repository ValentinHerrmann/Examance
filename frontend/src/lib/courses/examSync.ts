/** Takes a course's students into an exam and keeps them in step (issue #374, docs/dev/courses.md): exam rows are copies with their own per-exam pseudonym and a sealed link (`rosterStudentId`) back to the persistent student. Always planned first and shown before anything is written; a past exam is never changed by the course on its own. */

import type { StudentRecord } from '#lib/db/schema';
import { nameKey } from '#lib/lms/contacts';
import { studentRepository } from '#lib/repositories/studentRepository';
import { listedStudent } from '#lib/students/classList';
import { newTrashGroup } from '#lib/trash/group';
import { contactOf, isActive, type CourseMember } from './courseRoster';
import { SYNC_FIELDS, sameField, type SyncField } from './examOverrides';

export interface SyncUpdate {
  row: StudentRecord;
  member: CourseMember;
  /** What changes on the exam row (names of fields, for the preview). */
  fields: string[];
  /** Fields changed for this exam only that differ from the course and stay. */
  kept: string[];
  next: StudentRecord;
}

export interface KeptChanges {
  row: StudentRecord;
  member: CourseMember;
  fields: string[];
}

export interface SyncPlan {
  /** Active members without an exam row. */
  add: CourseMember[];
  /** Ids of the members in *add* ticked by default: all at the first take-over, else those who joined on or after the day the exam was created (the others were probably removed from this exam on purpose). */
  addTicked: string[];
  /** Exam rows with exam-only changes the sync keeps. */
  kept: KeptChanges[];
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

/** The course's value of a synced field. */
function courseValue(member: CourseMember, field: SyncField): Partial<StudentRecord> {
  return field === 'classPosition' ? { classPosition: member.enrolment.classPosition } : { [field]: member.student[field] };
}

/** The exam row with the persistent student's data and the course number; the pseudonym and sticker payload stay, and exam-only changes stay unless *resetKept*. */
function synced(row: StudentRecord, member: CourseMember, resetKept = false): SyncUpdate {
  const own = new Set(resetKept ? [] : (row.examOverrides ?? []));
  const next: StudentRecord = { ...row, rosterStudentId: member.student.id, fromList: true };
  if (resetKept) delete next.examOverrides;
  const fields: string[] = [];
  const kept: string[] = [];
  for (const f of SYNC_FIELDS) {
    const value = courseValue(member, f);
    if (f === 'classPosition' && value.classPosition === undefined) continue;
    if (sameField(value, row, f)) continue;
    if (own.has(f)) {
      kept.push(f);
      continue;
    }
    Object.assign(next, { [f]: value[f] || undefined });
    fields.push(f);
  }
  if (row.rosterStudentId !== member.student.id) fields.push('link');
  return { row, member, fields, kept, next };
}

/** *row* with the course values of *fields* again and those fields no longer exam-only; without a member (left the course meanwhile) only the marks go. */
export function resetOverrides(row: StudentRecord, member: CourseMember | undefined, fields: readonly SyncField[]): StudentRecord {
  const next: StudentRecord = { ...row };
  for (const f of fields) {
    if (!member) break;
    const value = courseValue(member, f);
    // A course without numbers keeps the exam's number, as the sync does.
    if (f === 'classPosition' && value.classPosition === undefined) continue;
    Object.assign(next, { [f]: value[f] || undefined });
  }
  const rest = (row.examOverrides ?? []).filter((f) => !fields.includes(f as SyncField));
  if (rest.length) next.examOverrides = rest;
  else delete next.examOverrides;
  return next;
}

/** What taking over or syncing *members* into an exam with *rows* would do; *examCreatedAt* decides which missing students are ticked. */
export function planExamSync(rows: readonly StudentRecord[], members: readonly CourseMember[], hasSubmission: (row: StudentRecord) => boolean, on?: string, examCreatedAt?: string): SyncPlan {
  const matched = matchRows(rows, members);
  const plan: SyncPlan = { add: [], addTicked: [], update: [], kept: [], left: [], unchanged: 0 };
  for (const [row, member] of matched) {
    if (!isActive(member.enrolment, on)) {
      plan.left.push({ row, member, scanned: hasSubmission(row) });
      continue;
    }
    const update = synced(row, member);
    if (update.fields.length) plan.update.push(update);
    else plan.unchanged++;
    if (update.kept.length) plan.kept.push({ row, member, fields: update.kept });
  }
  const present = new Set([...matched.values()].map((m) => m.student.id));
  plan.add = members.filter((m) => isActive(m.enrolment, on) && !present.has(m.student.id));
  const firstTakeOver = !rows.some((r) => r.rosterStudentId);
  const created = examCreatedAt?.slice(0, 10) ?? '';
  plan.addTicked = plan.add.filter((m) => firstTakeOver || (!!m.enrolment.joinedOn && !!created && m.enrolment.joinedOn >= created)).map((m) => m.student.id);
  return plan;
}

/** What the teacher chose in the preview: members to add, rows whose exam-only changes go back to the course, left rows to remove (by pseudonym). */
export interface SyncChoices {
  add: ReadonlySet<string>;
  reset: ReadonlySet<string>;
  removeLeft: ReadonlySet<string>;
}

/** Adds the chosen new members with the course's sticker payload; a row taken over meanwhile (another tab) stays as stored. */
async function addChosen(examId: string, members: SyncPlan["add"], stored: ReadonlyMap<string, unknown>, key: CryptoKey | null): Promise<void> {
  for (const member of members) {
    const { student } = member;
    const row = await listedStudent(examId, contactOf(student), student.stickerRaw); // NOSONAR: one row at a time keeps the order
    if (stored.has(row.pseudonymHmac)) continue;
    await studentRepository.save(synced({ ...row, mebisId: student.mebisId, artemisId: student.artemisId }, member).next, key); // NOSONAR: one row at a time keeps the order and the error report simple
  }
}

/** Writes a sync plan: the chosen new rows get the course's sticker payload (so stickers match across exams), updates are merged onto the row as stored now (the plan was read when the preview opened, #465), chosen exam-only changes go back to the course, and the chosen left students without a scan go to the trash. */
export async function applyExamSync(examId: string, plan: SyncPlan, choices: SyncChoices, key: CryptoKey | null): Promise<void> {
  const stored = new Map((await studentRepository.getByExamId(examId, key)).map((r) => [r.pseudonymHmac, r]));
  await addChosen(examId, plan.add.filter((m) => choices.add.has(m.student.id)), stored, key);
  // A row gone since the preview stays gone.
  for (const update of plan.update) {
    const now = stored.get(update.row.pseudonymHmac);
    if (now && !choices.reset.has(update.row.pseudonymHmac)) await studentRepository.save(synced(now, update.member).next, key); // NOSONAR: as above
  }
  for (const kept of plan.kept) {
    const now = stored.get(kept.row.pseudonymHmac);
    if (now && choices.reset.has(kept.row.pseudonymHmac)) await studentRepository.save(synced(now, kept.member, true).next, key); // NOSONAR: as above
  }
  const group = newTrashGroup();
  for (const { row, scanned } of plan.left) {
    if (scanned || !choices.removeLeft.has(row.pseudonymHmac)) continue;
    await studentRepository.delete(row, { group }); // NOSONAR: one row at a time, one trash group
  }
}
