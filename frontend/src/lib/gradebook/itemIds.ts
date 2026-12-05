/** Stable ids of generated grade items (issue #375): an exam's item and a term's final grades are the same row in every tab and browser, so ensuring one is an idempotent upsert. */
import { sha256Hex } from '#lib/crypto/hex';

/** A version-8 style UUID from a SHA-256 of the parts. */
async function stableUuid(...parts: string[]): Promise<string> {
  const hex = (await sha256Hex(parts.join('|'))).slice(0, 32).split('');
  hex[12] = '8';
  hex[16] = ((Number.parseInt(hex[16], 16) & 0x3) | 0x8).toString(16);
  const h = hex.join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

/** The grade item holding an exam's gradebook settings in a course. */
export const examItemId = (courseId: string, examId: string) => stableUuid('gradebook-exam', courseId.toLowerCase(), examId.toLowerCase());

/** The grade item holding a term's manual final grades in a course. */
export const finalItemId = (courseId: string, termId: string) => stableUuid('gradebook-final', courseId.toLowerCase(), termId);
