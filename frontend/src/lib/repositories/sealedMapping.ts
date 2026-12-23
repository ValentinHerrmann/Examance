/** API rows of courses, the roster and the gradebook as records and back (issues #374, #375). Pure: the agent connector maps with it too, so it never imports a store, Dexie or the API client. */
import { base64ToUint8Array, uint8ArrayToBase64 } from '#lib/crypto/aesGcm';
import type { CourseRecord, EnrolmentRecord, GradeEntryRecord, GradeItemRecord, ParticipationNoteRecord, RosterStudentRecord } from '#lib/db/schema';

/** A sealed payload as the API carries it (roster and gradebook rows). */
export interface SealedApi {
  payload_ciphertext_b64: string;
  payload_iv_b64: string;
  key_id_b64: string;
}

export interface CourseApi {
  id: string;
  title: string;
  archived_at?: string | null;
  created_at?: string;
  /** Sent back as `expected_updated_at` by writers that must not overwrite a newer copy (the agent connector). */
  updated_at?: string;
  details?: SealedApi | null;
}

export interface StudentApi extends SealedApi {
  id: string;
  updated_at?: string;
}

export interface EnrolmentApi extends SealedApi {
  id: string;
  course_id: string;
  student_id: string;
  updated_at?: string;
}

export interface ItemApi extends SealedApi {
  id: string;
  course_id: string;
  updated_at?: string;
}

export interface EntryApi extends SealedApi {
  id: string;
  item_id: string;
  student_id: string;
  updated_at?: string;
  /** When an agent token last wrote the grade (server-recorded); null for a signed-in session or an unknown writer. */
  agent_token_at?: string | null;
}

/** A sealed record's payload as the API carries it, labelled with the data-key generation *keyId*. */
export function sealedApiWith(record: { payloadCt?: Uint8Array; payloadIv?: Uint8Array }, keyId: Uint8Array): SealedApi {
  if (!record.payloadCt || !record.payloadIv) throw new Error('Record is not sealed.');
  return {
    payload_ciphertext_b64: uint8ArrayToBase64(record.payloadCt),
    payload_iv_b64: uint8ArrayToBase64(record.payloadIv),
    key_id_b64: uint8ArrayToBase64(keyId),
  };
}

/** A sealed payload from the API as a record's fields. */
export function sealedFields(row: SealedApi | null | undefined): { payloadCt?: Uint8Array; payloadIv?: Uint8Array } {
  if (!row) return {};
  return { payloadCt: base64ToUint8Array(row.payload_ciphertext_b64), payloadIv: base64ToUint8Array(row.payload_iv_b64) };
}

export interface NoteApi extends SealedApi {
  id: string;
  course_id: string;
  student_id: string;
  created_at?: string;
  updated_at?: string;
}

export const mapApiToParticipationNote = (row: NoteApi): ParticipationNoteRecord => ({
  id: row.id,
  courseId: row.course_id,
  studentId: row.student_id,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  ...sealedFields(row),
});

export function mapApiToCourse(row: CourseApi): CourseRecord {
  return { id: row.id, title: row.title, archivedAt: row.archived_at ?? null, createdAt: row.created_at, ...sealedFields(row.details) };
}

export function mapApiToRosterStudent(row: StudentApi): RosterStudentRecord {
  return { id: row.id, updatedAt: row.updated_at, ...sealedFields(row) };
}

export function mapApiToEnrolment(row: EnrolmentApi): EnrolmentRecord {
  return { id: row.id, courseId: row.course_id, studentId: row.student_id, updatedAt: row.updated_at, ...sealedFields(row) };
}

export const mapApiToGradeItem = (row: ItemApi): GradeItemRecord => ({ id: row.id, courseId: row.course_id, updatedAt: row.updated_at, ...sealedFields(row) });

export const mapApiToGradeEntry = (row: EntryApi): GradeEntryRecord => ({
  id: row.id,
  itemId: row.item_id,
  studentId: row.student_id,
  updatedAt: row.updated_at,
  ...(row.agent_token_at ? { agentTokenAt: row.agent_token_at } : {}),
  ...sealedFields(row),
});
