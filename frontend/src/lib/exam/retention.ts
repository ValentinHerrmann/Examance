/** How long a new exam is kept before retention erases it, unless the teacher changes it; one default for the new-exam form, imports, example data and the agent bridge. */
export const DEFAULT_RETENTION_DAYS = 365;

/** The server's retention window in days from today (`retention_min_days`/`retention_max_days` of `GET /user/capabilities`); pure, so the agent bridge can use this module. */
export interface RetentionWindow {
  minDays: number;
  maxDays: number;
}

/** The server's defaults (RETENTION_MIN_DAYS = 0, RETENTION_MAX_DAYS = 3650), used until the capabilities are known. */
export const DEFAULT_RETENTION_WINDOW: RetentionWindow = { minDays: 0, maxDays: 3650 };

const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The local calendar day *days* after *now*, as an ISO date. */
function dayAfter(now: Date, days: number): string {
  const d = new Date(now);
  d.setDate(d.getDate() + days);
  return isoDay(d);
}

/** The default `retention_until` (ISO date) of an exam created at *now*: a local calendar day (#476), moved into the server's window. */
export function defaultRetentionUntil(now = Date.now(), window = DEFAULT_RETENTION_WINDOW): string {
  const days = Math.min(Math.max(DEFAULT_RETENTION_DAYS, window.minDays), window.maxDays);
  return dayAfter(new Date(now), days);
}

export type RetentionError = 'required' | 'past' | 'tooSoon' | 'tooFar';

/** The earliest and latest retention date the server accepts today (ISO dates). */
export function retentionBounds(window = DEFAULT_RETENTION_WINDOW, now = new Date()): { earliest: string; latest: string } {
  return { earliest: dayAfter(now, window.minDays), latest: dayAfter(now, window.maxDays) };
}

/** Why *value* (ISO date) cannot be saved as the retention date, or null: an empty field would clear it and an out-of-window date is refused by the server. */
export function retentionError(value: string, window = DEFAULT_RETENTION_WINDOW, now = new Date()): RetentionError | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'required';
  if (value < isoDay(now)) return 'past';
  const { earliest, latest } = retentionBounds(window, now);
  if (value < earliest) return 'tooSoon';
  return value > latest ? 'tooFar' : null;
}
