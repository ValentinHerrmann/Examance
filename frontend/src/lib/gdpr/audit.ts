/** The local GDPR audit trail (Art. 15 exports, Art. 17 erasures): one way to seal an entry and to require the open workspace. */
import { get } from 'svelte/store';
import { encryptAuditEntry } from '#lib/db/dbEncryption';
import type { AuditEntry } from '#lib/db/schema';
import { sessionStore } from '#lib/stores/session';

/** The session key, or *message* as the error when the workspace is locked. */
export function requireSessionKey(message: string): CryptoKey {
  const key = get(sessionStore).sessionKey;
  if (!key) throw new Error(message);
  return key;
}

/** A sealed audit entry, ready for `db.auditLog.add`; sealed before the action it records so a failure leaves nothing half-logged. */
export function sealAuditEntry(action: AuditEntry['action'], targetId: string, note: string, key: CryptoKey | null, id: string = crypto.randomUUID()): Promise<AuditEntry> {
  return encryptAuditEntry({ id, action, targetId, timestamp: new Date().toISOString(), note }, key);
}
