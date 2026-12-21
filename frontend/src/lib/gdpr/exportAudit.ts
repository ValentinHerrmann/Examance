/** Audit log helper for CSV, PDF and data exports. */

import { db } from '#lib/db/db';
import { sealAuditEntry } from '#lib/gdpr/audit';

/** Log a CSV or data export (`exportFormat` e.g. 'CSV', '.bgproj', 'PDF') of an exam, or with *what* of another target such as a course's participation log (`targetId` = the course id), to the audit log, encrypted with the session `key`; the raw id, like every other audit entry, so a scoped archive finds it (issue #473). */
export async function logExportAction(targetId: string, exportFormat: string, key: CryptoKey | null, what = 'Grade export'): Promise<string> {
  const entry = await sealAuditEntry('EXPORT', targetId, `${what} in format: ${exportFormat}`, key);
  await db.auditLog.add(entry);
  return entry.id;
}
