import { pseudonymMasterKey } from '#lib/crypto/pseudonymKey';
import type { StudentRecord, SubmissionRecord } from '#lib/db/schema';
import { buildSubmissionMapWith } from './submissionJoin';

/** `buildSubmissionMapWith` under the session's data key. */
export function buildSubmissionMap(submissions: SubmissionRecord[], students: StudentRecord[] = []): Promise<Map<string, SubmissionRecord>> {
  return buildSubmissionMapWith(pseudonymMasterKey(), submissions, students);
}
