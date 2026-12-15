/** How long a new exam is kept before retention erases it, unless the teacher changes it; one default for the new-exam form, imports, example data and the agent bridge. */
export const DEFAULT_RETENTION_DAYS = 365;

/** The server's retention window in days from today (`retention_min_days`/`retention_max_days` of `GET /user/capabilities`); pure, so the agent bridge can use this module. */
export interface RetentionWindow {
  minDays: number;
  maxDays: number;
}

/** The server's defaults (RETENTION_MIN_DAYS = 0, RETENTION_MAX_DAYS = 3650), used until the capabilities are known. */
export const DEFAULT_RETENTION_WINDOW: RetentionWindow = { minDays: 0, maxDays: 3650 };

/** The UTC calendar day *days* after *now*, as an ISO date: the server judges `retention_until` against its own UTC day. */
function dayAfter(now: Date, days: number): string {
  const d = new Date(now.getTime());
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The default `retention_until` (ISO date) of an exam created at *now*: a UTC day kept a day inside the server's window where it can, so a date change between here and the server never puts it outside. */
export function defaultRetentionUntil(now = Date.now(), window = DEFAULT_RETENTION_WINDOW): string {
  const inside = window.maxDays - window.minDays >= 2 ? 1 : 0;
  const days = Math.min(Math.max(DEFAULT_RETENTION_DAYS, window.minDays + inside), window.maxDays - inside);
  return dayAfter(new Date(now), days);
}

export type RetentionError = 'required' | 'past' | 'tooSoon' | 'tooFar';

/** The earliest and latest retention date the server accepts today, on its UTC day (ISO dates). */
export function retentionBounds(window = DEFAULT_RETENTION_WINDOW, now = new Date()): { earliest: string; latest: string } {
  return { earliest: dayAfter(now, window.minDays), latest: dayAfter(now, window.maxDays) };
}

/** Why *value* (ISO date) cannot be saved as the retention date, or null: an empty field would clear it and an out-of-window date (judged on the server's UTC day) is refused by the server. */
export function retentionError(value: string, window = DEFAULT_RETENTION_WINDOW, now = new Date()): RetentionError | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'required';
  if (value < dayAfter(now, 0)) return 'past';
  const { earliest, latest } = retentionBounds(window, now);
  if (value < earliest) return 'tooSoon';
  return value > latest ? 'tooFar' : null;
}
