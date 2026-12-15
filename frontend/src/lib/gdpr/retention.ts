/** GDPR retention verification: checks a project/exam retention period against the current date (Art. 5(1)(e)). */
import { today } from '#lib/courses/enrolment';

export interface RetentionCheckResult {
  isExpired: boolean;
  expiresAt: string;
  daysRemaining: number;
}

/** Days from local calendar day *from* to *to* (both YYYY-MM-DD); UTC arithmetic so DST never shifts the count. */
function daysBetween(from: string, to: string): number {
  const utc = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  return Math.round((utc(to) - utc(from)) / 86_400_000);
}

/** Whether the exam is past its retention date in local calendar days: like the server, expired only once the date lies before today. */
export function checkRetention(expiresAtIso: string, now = new Date()): RetentionCheckResult {
  const daysRemaining = daysBetween(today(now), expiresAtIso.slice(0, 10));
  return {
    isExpired: daysRemaining < 0,
    expiresAt: expiresAtIso,
    daysRemaining,
  };
}
