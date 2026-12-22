import type { DeliveryStatus } from '#lib/api/resultShares';
import { mailNeed } from './sendRun';

export type DeliveryBadge = DeliveryStatus | 'revoked';

/** What the Share table shows in "Zustellung": a message that is not sent, unclear or failed always (it needs the teacher); "sent" only while the link still works, else "revoked" (revoked or expired, the API keeps no record of which); nothing without a delivery. */
export function deliveryBadge(student: { delivery?: { status: DeliveryStatus }; share?: unknown }): DeliveryBadge | null {
  const d = student.delivery;
  if (!d) return null;
  if (mailNeed(d) !== 'done') return d.status;
  return student.share ? d.status : 'revoked';
}
