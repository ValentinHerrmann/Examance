/** Enrolment dates (issue #374). Pure: the agent connector decides who is in a course with it too. */
import type { EnrolmentRecord } from '#lib/db/schema';
import { isoDay } from '#lib/utils/isoDay';

/** Today as an ISO date in local time (enrolment dates are calendar days). */
export function today(now = new Date()): string {
  return isoDay(now);
}

/** Still in the course: no leaving date, or one still ahead. */
export function isActive(enrolment: Pick<EnrolmentRecord, 'leftOn'>, on = today()): boolean {
  return !enrolment.leftOn || enrolment.leftOn > on;
}
