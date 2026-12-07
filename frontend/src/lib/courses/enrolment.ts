/** Enrolment dates (issue #374). Pure: the agent connector decides who is in a course with it too. */
import type { EnrolmentRecord } from '#lib/db/schema';

/** Today as an ISO date in local time (enrolment dates are calendar days). */
export function today(now = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Still in the course: no leaving date, or one still ahead. */
export function isActive(enrolment: Pick<EnrolmentRecord, 'leftOn'>, on = today()): boolean {
  return !enrolment.leftOn || enrolment.leftOn > on;
}
